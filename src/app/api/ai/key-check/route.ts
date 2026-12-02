import { NextResponse } from 'next/server';
import {
  API_KEY_MIN, DEFAULT_OPENAI_BASE, GEMINI_HOST, OPENROUTER_BASE,
  classifyProviderStatus, isOpenAiBase, normalizeApiKey, redactKey,
  type ProviderErrorCode,
} from '@/lib/nexus/ai-providers';
import { LIMITS, limitFor, rateLimit, rateLimitMessage } from '@/lib/nexus/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface KeyCheckBody {
  provider?: string;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

const TIMEOUT_MS = 15_000;

/** Key checks hit the provider without spending tokens, so allow fewer. */
const CHECK_LIMIT = LIMITS.keyCheck.limit;
const CHECK_WINDOW_MS = LIMITS.keyCheck.windowMs;

interface Failure { code: ProviderErrorCode; status?: number; message: string }

class KeyCheckFailure extends Error {
  code: ProviderErrorCode;
  status?: number;
  constructor(failure: Failure) {
    super(failure.message);
    this.code = failure.code;
    this.status = failure.status;
  }
}

function failure(status: number, body: string): KeyCheckFailure {
  const mapped = classifyProviderStatus(status, body.slice(0, 600));
  return new KeyCheckFailure({ code: mapped.code, status, message: mapped.message });
}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
      throw new KeyCheckFailure({ code: 'timeout', message: 'The provider did not answer in time.' });
    }
    throw new KeyCheckFailure({ code: 'upstream', message: 'The provider could not be reached.' });
  }
  if (!res.ok) throw failure(res.status, await res.text().catch(() => ''));
  return res.json().catch(() => null);
}

/** Model ids that cannot hold a chat conversation; keep the dropdown honest. */
const NON_CHAT = /whisper|tts|embed|moderation|guard|rerank|image|audio|dall|sora|speech/i;

export async function POST(req: Request) {
  const quota = rateLimit('key-check', req, limitFor(CHECK_LIMIT), CHECK_WINDOW_MS);
  if (!quota.allowed) {
    const message = rateLimitMessage('key checks', quota.retryAfter);
    return NextResponse.json(
      { ok: false, code: 'rate_limit', message, retryAfter: quota.retryAfter },
      { status: 429, headers: { 'Retry-After': String(quota.retryAfter) } },
    );
  }

  let body: KeyCheckBody;
  try {
    body = (await req.json()) as KeyCheckBody;
  } catch {
    return NextResponse.json({ ok: false, code: 'bad_request', message: 'Invalid JSON body' }, { status: 400 });
  }

  const provider = body.provider === 'gemini' ? 'gemini' : body.provider === 'openai' ? 'openai' : null;
  if (!provider) {
    return NextResponse.json({ ok: false, code: 'bad_request', message: 'Unknown provider.' }, { status: 400 });
  }

  const { key, truncated } = normalizeApiKey(body.apiKey ?? '');
  if (key.length < API_KEY_MIN) {
    return NextResponse.json({
      ok: false,
      code: 'bad_request',
      message: 'That key looks too short to be valid.',
      truncated,
    });
  }

  const baseUrl = (body.baseUrl ?? '').trim() || DEFAULT_OPENAI_BASE;
  if (provider === 'openai' && !isOpenAiBase(baseUrl)) {
    return NextResponse.json(
      { ok: false, code: 'bad_request', message: 'That provider host is not supported.' },
      { status: 400 },
    );
  }

  try {
    if (provider === 'gemini') {
      const data = (await getJson(
        `https://${GEMINI_HOST}/v1beta/models?pageSize=100`,
        { 'x-goog-api-key': key },
      )) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] } | null;
      const models = (data?.models ?? [])
        .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
        .map((m) => (m.name ?? '').replace(/^models\//, ''))
        .filter(Boolean);
      return NextResponse.json({ ok: true, code: 'ok', models, truncated });
    }

    // OpenRouter's /models endpoint is public, so it cannot prove a key is valid.
    if (baseUrl === OPENROUTER_BASE) {
      await getJson(`${OPENROUTER_BASE}/key`, { Authorization: `Bearer ${key}` });
      const data = (await getJson(`${OPENROUTER_BASE}/models`, { Authorization: `Bearer ${key}` })) as
        | { data?: { id?: string }[] }
        | null;
      const ids = (data?.data ?? []).map((m) => m.id ?? '').filter(Boolean);
      const free = ids.filter((id) => id === 'openrouter/free' || id.endsWith(':free'));
      const rest = ids.filter((id) => !free.includes(id));
      return NextResponse.json({ ok: true, code: 'ok', models: [...free, ...rest].slice(0, 100), truncated });
    }

    // OpenAI and Groq both require the key on /models.
    const data = (await getJson(`${baseUrl}/models`, { Authorization: `Bearer ${key}` })) as
      | { data?: { id?: string }[] }
      | null;
    const models = (data?.data ?? [])
      .map((m) => m.id ?? '')
      .filter((id) => Boolean(id) && !NON_CHAT.test(id));
    return NextResponse.json({ ok: true, code: 'ok', models, truncated });
  } catch (e) {
    const failed = e instanceof KeyCheckFailure
      ? e
      : { code: 'upstream' as ProviderErrorCode, status: undefined, message: 'The provider could not be reached.' };
    return NextResponse.json({
      ok: false,
      code: failed.code,
      status: failed.status,
      message: redactKey(failed.message, key),
      truncated,
    });
  }
}
