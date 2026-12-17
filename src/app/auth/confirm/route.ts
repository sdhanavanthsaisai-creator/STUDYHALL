import type { EmailOtpType } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServerClient } from '@/lib/supabase-server';

const ALLOWED_OTP_TYPES = new Set(['email', 'signup', 'recovery']);

/**
 * Email link landing route.
 *
 * Supports both Supabase link styles:
 *  - `?token_hash=...&type=email|signup|recovery` (custom email templates)
 *  - `?code=...` (default ConfirmationURL with PKCE redirect_to)
 *
 * On success the session cookies are written server-side and the user is sent
 * to `next` (same-origin paths only) or `/`. Recovery links always land on
 * `/?flow=recovery` so the client can ask for a new password.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const tokenHash = searchParams.get('token_hash');
  const rawType = searchParams.get('type');
  const code = searchParams.get('code');
  const next = searchParams.get('next');
  const destination = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const origin = request.nextUrl.origin;
  const failure = searchParams.get('error') || searchParams.get('error_code');

  if (failure) {
    return NextResponse.redirect(new URL('/?auth_error=verification', origin));
  }

  const hasTokenHash = Boolean(tokenHash && rawType && ALLOWED_OTP_TYPES.has(rawType));
  if (!hasTokenHash && !code) {
    return NextResponse.redirect(new URL('/?auth_error=verification', origin));
  }

  const supabase = await getSupabaseServerClient();
  if (!supabase) return NextResponse.redirect(new URL('/?auth_error=config', origin));

  let error: unknown = null;
  if (hasTokenHash) {
    const result = await supabase.auth.verifyOtp({
      token_hash: tokenHash as string,
      type: rawType as EmailOtpType,
    });
    error = result.error;
  } else {
    const result = await supabase.auth.exchangeCodeForSession(code as string);
    error = result.error;
  }

  if (error) {
    return NextResponse.redirect(new URL('/?auth_error=verification', origin));
  }

  const isRecovery = rawType === 'recovery' || destination.includes('flow=recovery');
  const redirect = isRecovery
    ? new URL(destination.includes('flow=recovery') ? destination : '/?flow=recovery', origin)
    : new URL(destination, origin);
  return NextResponse.redirect(redirect);
}
