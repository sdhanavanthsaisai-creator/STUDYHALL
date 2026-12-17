import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Refreshes the Supabase session for page requests.
 *
 * Static files, Next.js assets, API routes (which refresh cookies themselves)
 * and the email-confirm route are deliberately outside the matcher. A Supabase
 * outage must never block CSS/JS or a page response, so a failed refresh falls
 * through to the normal response instead of throwing.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  try {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
        },
      },
    });

    await supabase.auth.getClaims();
  } catch (error) {
    console.error('[proxy] session refresh failed:', error instanceof Error ? error.message : String(error));
    return NextResponse.next({ request });
  }
  return response;
}

export const config = {
  matcher: [
    // Skip API routes, the email confirm handler, all Next assets and every
    // request for a file with an extension (CSS, JS, fonts, images, manifest,
    // robots.txt, source maps, ...). Only real page routes reach the proxy.
    '/((?!api/|auth/confirm|_next/|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)',
  ],
};
