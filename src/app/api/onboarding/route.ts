import { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { getSupabaseServerClient } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { parsePlan, readStoredPlan } from '@/lib/nexus/onboarding/schema';
import { planToProfileFields } from '@/lib/nexus/onboarding/services/profile-mapper';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Adaptive onboarding persistence.
 *
 * GET  returns the signed-in user's plan, their profile fields and whether
 *      onboarding is complete.
 * POST validates a plan and writes it to `public.profiles.onboarding`.
 *
 * Why a separate route from `/api/account/bootstrap`: bootstrap is an idempotent
 * *create* that also overwrites every profile column with defaults when a field
 * is omitted. Saving a partial personalization edit through it would blank
 * fields the user did not touch. This route only writes what it was given.
 *
 * Authorization: the user id always comes from the server session. The body has
 * no user id and cannot target another row.
 */

/** Refuse oversized bodies before parsing: the plan is bounded, so 64 KB is plenty. */
const MAX_BODY_BYTES = 64 * 1024;

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

async function authenticatedUser(): Promise<{ user: User } | { response: NextResponse }> {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return {
      response: NextResponse.json(
        { error: 'not_configured', message: 'Account services are not configured on this deployment.' },
        { status: 503 },
      ),
    };
  }
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return {
      response: NextResponse.json(
        { error: 'unauthenticated', message: 'Your session expired. Please sign in again.' },
        { status: 401 },
      ),
    };
  }
  return { user: data.user };
}

const PROFILE_COLUMNS =
  'full_name, university, degree, semester, daily_target_hours, weekly_coding_target_hours, dsa_active, onboarding, onboarding_completed';

export async function GET() {
  const auth = await authenticatedUser();
  if ('response' in auth) return auth.response;

  const admin = getSupabaseAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: 'service_role_missing', message: 'Personalization is unavailable on this deployment.' },
      { status: 503 },
    );
  }

  const { data, error } = await admin
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', auth.user.id)
    .maybeSingle();

  if (error) {
    console.error('[onboarding] read failed', error.code, error.message);
    return NextResponse.json(
      { error: 'read_failed', message: "We couldn't load your personalization. Retry in a moment." },
      { status: 500 },
    );
  }

  const fallbackName = text(data?.full_name, 120);
  const { plan, legacy } = readStoredPlan(data?.onboarding, fallbackName);
  // A profile row exists but the jsonb is empty: keep whatever columns already
  // describe the user rather than showing an empty wizard.
  const hydrated = {
    ...plan,
    name: plan.name || fallbackName,
    education: {
      ...plan.education,
      institution: plan.education.institution || text(data?.university, 120),
      degree: plan.education.degree || text(data?.degree, 120),
      semester: plan.education.semester ?? (typeof data?.semester === 'number' ? data.semester : null),
    },
  };

  return NextResponse.json(
    {
      plan: hydrated,
      legacy,
      completed: data?.onboarding_completed === true,
      profile: {
        fullName: fallbackName,
        dsaActive: data?.dsa_active === true,
        dailyTargetHours: data?.daily_target_hours ?? null,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(request: Request) {
  const auth = await authenticatedUser();
  if ('response' in auth) return auth.response;

  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'too_large', message: 'That request was too large.' }, { status: 413 });
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return NextResponse.json({ error: 'invalid_body', message: 'That request could not be read.' }, { status: 400 });
  }
  if (raw.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'too_large', message: 'That request was too large.' }, { status: 413 });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid_json', message: 'That request could not be read.' }, { status: 400 });
  }

  // Only these keys are honoured. Anything else in the body is ignored rather
  // than mass-assigned into the row.
  const parsed = parsePlan({ ...(body.plan as Record<string, unknown>), completed: body.complete === true });
  if (!parsed.ok) {
    return NextResponse.json(
      { error: 'invalid_plan', message: parsed.message, issues: parsed.issues },
      { status: 400 },
    );
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: 'service_role_missing', message: 'Personalization is unavailable on this deployment.' },
      { status: 503 },
    );
  }

  // Completing setup needs a name; a partial save does not.
  if (body.complete === true && !parsed.plan.name.trim()) {
    return NextResponse.json(
      { error: 'invalid_plan', message: 'Enter the name you want to see on your dashboard.' },
      { status: 400 },
    );
  }

  const plan = { ...parsed.plan, updatedAt: new Date().toISOString() };
  const row: Record<string, unknown> = { onboarding: plan };

  // Profile columns are only touched when the caller asked for it, so a settings
  // edit cannot silently reset a daily target the user changed elsewhere.
  if (body.syncProfile === true) {
    const fields = planToProfileFields(plan);
    row.full_name = fields.fullName;
    row.university = fields.university;
    row.degree = fields.degree;
    row.semester = fields.semester;
    row.daily_target_hours = fields.dailyTargetHours;
    row.weekly_coding_target_hours = fields.weeklyCodingTargetHours;
  }

  // `onboarding_completed` is only ever raised here. Partial onboarding must not
  // mark an account complete, and completing is the wizard's job, not a retry's.
  if (body.complete === true) row.onboarding_completed = true;
  if (body.reset === true) row.onboarding_completed = false;

  const { data: updated, error } = await admin
    .from('profiles')
    .update(row)
    .eq('id', auth.user.id)
    .select('id');

  if (error) {
    console.error('[onboarding] write failed', error.code, error.message);
    return NextResponse.json(
      { error: 'save_failed', message: "We couldn't save your personalization. Retry in a moment." },
      { status: 500 },
    );
  }

  // A profile row normally exists by now (bootstrap creates it on sign-in). If
  // it somehow does not, create the minimum row rather than losing the answers.
  if (!updated || updated.length === 0) {
    const { error: insertError } = await admin
      .from('profiles')
      .upsert({ id: auth.user.id, email: auth.user.email, full_name: plan.name, ...row }, { onConflict: 'id' });
    if (insertError) {
      console.error('[onboarding] bootstrap-after-write failed', insertError.code, insertError.message);
      return NextResponse.json(
        { error: 'save_failed', message: "We couldn't save your personalization. Retry in a moment." },
        { status: 500 },
      );
    }
  }

  return NextResponse.json(
    { ok: true, plan, completed: body.complete === true },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
