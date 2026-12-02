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

/** When the table is full of live slots, evict down to this share of it. */
const EVICT_TO = 0.8;

export interface RateLimitVerdict {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the caller may retry; 0 when allowed. */
  retryAfter: number;
}

/**
 * Is something in front of us that sets the forwarding headers for real?
 * Without a proxy, a client can send any x-forwarded-for it likes, so honouring
 * it locally would let one caller mint an unlimited supply of budgets. Vercel
 * sets VERCEL=1; another trusted proxy can set TRUST_PROXY=1.
 */
const TRUST_FORWARDED = Boolean(process.env.VERCEL) || process.env.TRUST_PROXY === '1';

/**
 * Best-effort client address. Behind a trusted proxy the leftmost forwarded hop
 * is the caller; anywhere else every caller shares one 'local' bucket, because
 * there is no address the request cannot lie about.
 */
export function clientIp(req: Request): string {
  if (!TRUST_FORWARDED) return 'local';
  const forwarded = req.headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  if (first) return first;
  return req.headers.get('x-real-ip')?.trim() || 'local';
}

/**
 * Trim the table: drop expired windows, then — if it is still full because every
 * tracked caller is live — evict the least recently active slots down to a low
 * watermark. Clearing everything would hand every caller a fresh budget at once,
 * which is exactly what a flood wants.
 */
function prune(now: number, windowMs: number) {
  for (const [slot, hits] of WINDOWS) {
    const last = hits[hits.length - 1] ?? 0;
    if (now - last >= windowMs) WINDOWS.delete(slot);
  }
  if (WINDOWS.size < MAX_KEYS) return;

  const byAge = [...WINDOWS.entries()].sort(
    (a, b) => (a[1][a[1].length - 1] ?? 0) - (b[1][b[1].length - 1] ?? 0),
  );
  const keep = Math.floor(MAX_KEYS * EVICT_TO);
  for (let i = 0; i < byAge.length - keep; i += 1) WINDOWS.delete(byAge[i][0]);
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
