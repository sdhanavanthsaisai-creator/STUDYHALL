/**
 * Lightweight per-IP throttling for the AI routes.
 *
 * These routes are a proxy: a caller can send a garbage key as fast as they can
 * type, and every attempt becomes an outbound request. A fixed sliding window in
 * process memory is enough to blunt that, and needs no dependency.
 *
 * Honest limits: this is per server instance, so on a serverless host each warm
 * instance keeps its own window and a cold start forgets it. It is a speed bump,
 * not a hard quota — but it stops a script hammering one instance, which is what
 * we need here. Nothing is persisted and no IP is ever logged or stored.
 */

const WINDOWS = new Map<string, number[]>();

/** Above this many tracked addresses, prune aggressively instead of growing. */
const MAX_KEYS = 5_000;

export interface RateLimitVerdict {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the caller may retry; 0 when allowed. */
  retryAfter: number;
}

/** Best-effort client address. Vercel sets x-forwarded-for; localhost has none. */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  if (first) return first;
  return req.headers.get('x-real-ip')?.trim() || 'local';
}

function prune(now: number, windowMs: number) {
  for (const [slot, hits] of WINDOWS) {
    const last = hits[hits.length - 1] ?? 0;
    if (now - last >= windowMs) WINDOWS.delete(slot);
  }
  // Every slot was live and the table is still full: drop it rather than leak.
  if (WINDOWS.size >= MAX_KEYS) WINDOWS.clear();
}

/**
 * Count one hit for `bucket` + caller and say whether it fits under `limit`
 * hits per `windowMs`. Rejected hits are not counted, so a caller who waits out
 * the window gets a clean slate instead of a self-inflicted lockout.
 */
export function rateLimit(
  bucket: string,
  req: Request,
  limit: number,
  windowMs: number,
): RateLimitVerdict {
  const now = Date.now();
  const slot = `${bucket}:${clientIp(req)}`;
  let hits = WINDOWS.get(slot);
  if (!hits) {
    if (WINDOWS.size >= MAX_KEYS) prune(now, windowMs);
    hits = [];
    WINDOWS.set(slot, hits);
  }

  const recent = hits.filter((t) => now - t < windowMs);
  const allowed = recent.length < limit;
  if (allowed) recent.push(now);
  WINDOWS.set(slot, recent);

  const oldest = recent[0] ?? now;
  const retryAfter = allowed ? 0 : Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));

  return {
    allowed,
    limit,
    remaining: Math.max(0, limit - recent.length),
    retryAfter,
  };
}

/** One-second phrasing shared by both routes, so the 429s read the same. */
export function rateLimitMessage(what: string, retryAfter: number): string {
  return `Too many ${what} from this network. Try again in ${retryAfter} second${retryAfter === 1 ? '' : 's'}.`;
}
