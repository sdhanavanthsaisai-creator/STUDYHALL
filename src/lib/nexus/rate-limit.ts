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

import { createHash } from 'node:crypto';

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
 * The limits themselves, shared by the routes and the status endpoint so the
 * numbers a caller is shown are the numbers that are enforced.
 */
export const LIMITS = {
  coach: { limit: 20, windowMs: 60_000, kicksIn: 'coach messages' },
  keyCheck: { limit: 10, windowMs: 60_000, kicksIn: 'key checks' },
} as const;

/**
 * Is something in front of us that sets the forwarding headers for real?
 * Without a proxy, a client can send any x-forwarded-for it likes, so honouring
 * it locally would let one caller mint an unlimited supply of budgets. Vercel
 * sets VERCEL=1; another trusted proxy can set TRUST_PROXY=1.
 */
const TRUST_FORWARDED = Boolean(process.env.VERCEL) || process.env.TRUST_PROXY === '1';

/**
 * Local runs get a much larger budget. With no trusted proxy every caller shares
 * one 'local' bucket, so your own clicking on a dev server would otherwise
 * throttle itself. Deployed builds keep the strict numbers; RATE_LIMIT_SCALE
 * overrides both if a run needs something else.
 */
const LIMIT_SCALE = (() => {
  const raw = Number(process.env.RATE_LIMIT_SCALE);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return process.env.NODE_ENV === 'production' ? 1 : 10;
})();

/** The ceiling that is actually enforced for a base limit. */
export function limitFor(limit: number): number {
  return Math.max(1, Math.round(limit * LIMIT_SCALE));
}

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
 * A short, one-way tag for whoever is asking, so a person can compare two
 * devices without us ever returning or logging their address.
 */
export function callerTag(req: Request): { tag: string; perCaller: boolean; trustedProxy: boolean } {
  const ip = clientIp(req);
  return {
    tag: createHash('sha256').update(ip).digest('hex').slice(0, 8),
    perCaller: ip !== 'local',
    trustedProxy: TRUST_FORWARDED,
  };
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

export interface RateStatus {
  limit: number;
  used: number;
  remaining: number;
  windowSeconds: number;
}

/** Read a caller's current window without spending any of it. */
export function rateStatus(
  bucket: string,
  req: Request,
  limit: number,
  windowMs: number,
): RateStatus {
  const now = Date.now();
  const ceiling = limitFor(limit);
  const hits = (WINDOWS.get(`${bucket}:${clientIp(req)}`) ?? []).filter((t) => now - t < windowMs);
  return {
    limit: ceiling,
    used: hits.length,
    remaining: Math.max(0, ceiling - hits.length),
    windowSeconds: Math.round(windowMs / 1000),
  };
}

/** One-second phrasing shared by both routes, so the 429s read the same. */
export function rateLimitMessage(what: string, retryAfter: number): string {
  return `Too many ${what} from this network. Try again in ${retryAfter} second${retryAfter === 1 ? '' : 's'}.`;
}
