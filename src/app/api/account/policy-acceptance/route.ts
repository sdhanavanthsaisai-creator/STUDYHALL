import { NextResponse } from 'next/server';
import { getSupabaseServerClient } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { LEGAL_UPDATED } from '@/lib/legal/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Records that a signed-in account accepted the current legal revision.
 *
 * Why a route instead of `supabase.auth.updateUser({ data })`: user metadata is
 * writable by the account holder from the browser, so it could not prove
 * anything. The row written here lives in public.policy_acceptances, which the
 * browser has no grant on, and the revision is taken from this deployment's
 * `LEGAL_UPDATED` rather than from the request body's intent — a caller can only
 * ever record acceptance of the text that was actually served.
 *
 * Before the migration is applied the table does not exist. That is not an
 * error for the app: the response says `storage: 'metadata'` and the client
 * keeps recording the acceptance in user metadata, exactly as it did before the
 * ledger existed. Once the table is there, the same call returns
 * `storage: 'ledger'` and the metadata copy stops being read.
 */

/** Postgres undefined_table: the policy_acceptances migration has not run yet. */
const MISSING_TABLE = '42P01';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function POST(request: Request) {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: 'not_configured', message: 'Account services are not configured on this deployment.' },
      { status: 503 },
    );
  }

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return NextResponse.json(
      { error: 'unauthenticated', message: 'Please sign in again to accept the updated policies.' },
      { status: 401 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid_json', message: 'That request could not be read.' }, { status: 400 });
  }

  // Only the revision this deployment serves may be recorded. Refusing anything
  // else means a row always means "this account was shown the current text and
  // accepted it", which is the whole point of keeping the record server-side.
  if (body.version !== LEGAL_UPDATED) {
    return NextResponse.json(
      {
        error: 'stale_version',
        message: 'Those policies have changed again. Reload the page and read the current version.',
      },
      { status: 409 },
    );
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    // No service-role key: this deployment runs on user metadata, as before.
    return NextResponse.json({ ok: true, storage: 'metadata' }, { headers: NO_STORE });
  }

  const { error: insertError } = await admin.from('policy_acceptances').upsert(
    // accepted_at is left to the column default so the timestamp is the server's.
    { user_id: data.user.id, policy_version: LEGAL_UPDATED },
    { onConflict: 'user_id,policy_version', ignoreDuplicates: true },
  );

  if (insertError) {
    if (insertError.code === MISSING_TABLE) {
      return NextResponse.json({ ok: true, storage: 'metadata' }, { headers: NO_STORE });
    }
    console.error('[account] policy acceptance write failed', insertError.code, insertError.message);
    return NextResponse.json(
      {
        error: 'policy_write_failed',
        message: "We couldn't save your acceptance. Check your connection and retry.",
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, storage: 'ledger' }, { headers: NO_STORE });
}
