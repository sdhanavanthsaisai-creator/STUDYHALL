import { NextResponse } from 'next/server';
import { LIMITS, callerTag, rateStatus } from '@/lib/nexus/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Read-only view of the throttling for whoever asks. It never spends a hit and
 * never returns the address: only a short one-way tag, so you can compare two
 * devices and see whether they land in the same bucket.
 */
export async function GET(req: Request) {
  const caller = callerTag(req);
  return NextResponse.json(
    {
      caller: caller.tag,
      perCaller: caller.perCaller,
      trustedProxy: caller.trustedProxy,
      coach: rateStatus('coach', req, LIMITS.coach.limit, LIMITS.coach.windowMs),
      keyCheck: rateStatus('key-check', req, LIMITS.keyCheck.limit, LIMITS.keyCheck.windowMs),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
