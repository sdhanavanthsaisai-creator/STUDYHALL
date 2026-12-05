import { NextResponse } from 'next/server';
import ZAI from 'z-ai-web-dev-sdk';
import type { AiStats } from '@/lib/nexus/types';
import { buildSystemPrompt, mockCoachReply } from '@/lib/nexus/ai-context';
import {
  API_KEY_MIN, DEFAULT_OPENAI_BASE, GEMINI_DEFAULT_MODEL, GEMINI_FALLBACK_MODEL, GEMINI_HOST,
  classifyProviderStatus, isOpenAiBase, normalizeApiKey, redactKey,
  type ProviderErrorCode,
} from '@/lib/nexus/ai-providers';
import { LIMITS, limitFor, rateLimit, rateLimitMessage } from '@/lib/nexus/rate-limit';

export const runtime = 'nodejs';
// Gemini can be slow on a cold start; do not let the platform kill the request
// before the per-model time budget below has had its say.
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

interface CoachMessage { role: 'user' | 'assistant'; content: string }
interface CoachBody {
  messages?: CoachMessage[];
  context?: AiStats;
  provider?: string;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

const MAX_MESSAGES = 12;
const TIMEOUT_MS = 30_000;
/** Per-attempt ceiling for Gemini, whose thinking models can be slow to start. */
const GEMINI_ATTEMPT_MS = 20_000;
/** Total budget across Gemini attempts: one primary plus one fast fallback. */
const GEMINI_TOTAL_MS = 45_000;

/** Per-IP ceiling for coach turns: generous for a person, hostile to a script. */
const COACH_LIMIT = LIMITS.coach.limit;
const COACH_WINDOW_MS = LIMITS.coach.windowMs;

class ProviderFailure extends Error {
  code: ProviderErrorCode;
  status?: number;
  constructor(code: ProviderErrorCode, status: number | undefined, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function timeoutFailure(): ProviderFailure {
  return new ProviderFailure('timeout', undefined, 'The provider did not answer in time.');
}

function networkFailure(e: unknown): ProviderFailure {
  if (e instanceof ProviderFailure) return e;
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) return timeoutFailure();
  return new ProviderFailure('upstream', undefined, 'The provider could not be reached.');
}

/** Native Gemini endpoint. The key travels in a header, never in the URL. */
async function callGemini(
  apiKey: string,
  model: string,
  system: string,
  history: CoachMessage[],
  timeoutMs: number,
): Promise<string> {
  const contents = history.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
  let res: Response;
  try {
    res = await fetch(
      `https://${GEMINI_HOST}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents,
          systemInstruction: { parts: [{ text: system }] },
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 700,
            // Gemini 3 models think at "medium" by default, which can run past
            // half a minute on a plain chat turn and then hit the abort below.
            // "low" keeps the coach responsive; "minimal" is rejected by 3.8
            // Flash, so it is not an option here.
            ...(model.startsWith('gemini-3') ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
  } catch (e) {
    throw networkFailure(e);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const mapped = classifyProviderStatus(res.status, detail.slice(0, 600));
    throw new ProviderFailure(mapped.code, res.status, mapped.message);
  }
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
  if (!text) throw new ProviderFailure('upstream', res.status, 'The provider returned an empty response.');
  return text;
}

/** Any OpenAI-compatible chat endpoint (OpenAI, Groq, OpenRouter). */
async function callOpenAiCompatible(
  apiKey: string,
  baseUrl: string,
  model: string,
  system: string,
  history: CoachMessage[],
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        max_tokens: 700,
        messages: [{ role: 'system', content: system }, ...history],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw networkFailure(e);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const mapped = classifyProviderStatus(res.status, detail.slice(0, 600));
    throw new ProviderFailure(mapped.code, res.status, mapped.message);
  }
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new ProviderFailure('upstream', res.status, 'The provider returned an empty response.');
  return text;
}

/** Built-in Nexus AI via z-ai-web-dev-sdk (server-side only). */
async function callNexus(system: string, history: CoachMessage[]): Promise<string> {
  const zai = await ZAI.create();
  const completion = await zai.chat.completions.create({
    messages: [
      { role: 'assistant', content: system },
      ...history,
    ],
    thinking: { type: 'disabled' },
  });
  const text = completion.choices[0]?.message?.content?.trim();
  if (!text) throw new Error('Nexus AI returned an empty response');
  return text;
}

export async function POST(req: Request) {
  const quota = rateLimit('coach', req, limitFor(COACH_LIMIT), COACH_WINDOW_MS);
  if (!quota.allowed) {
    const message = rateLimitMessage('coach messages', quota.retryAfter);
    return NextResponse.json(
      { error: message, code: 'rate_limit', retryAfter: quota.retryAfter },
      { status: 429, headers: { 'Retry-After': String(quota.retryAfter) } },
    );
  }

  let body: CoachBody;
  try {
    body = (await req.json()) as CoachBody;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const history = (body.messages ?? [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_MESSAGES);
  const context = body.context;
  const lastUser = [...history].reverse().find((m) => m.role === 'user')?.content ?? '';

  if (!history.length) {
    return NextResponse.json({ error: 'messages[] required' }, { status: 400 });
  }

  const system = context
    ? buildSystemPrompt(context)
    : 'You are Study Hall Coach, a concise, encouraging study coach. Answer in under 200 words with markdown.';

  const provider = body.provider === 'gemini' ? 'gemini' : body.provider === 'openai' ? 'openai' : 'nexus';
  const { key } = normalizeApiKey(body.apiKey ?? '');

  /** Offline answer used whenever a provider fails; the panel must never die. */
  const offlineReply = () =>
    context
      ? mockCoachReply(lastUser, context)
      : 'The AI provider is unreachable. Check your key in Settings, or keep using the built-in coach.';

  /** Provider failed: keep the panel alive with the offline answer, and say why. */
  const offline = (failure: { code: ProviderErrorCode; status?: number; message: string }) =>
    NextResponse.json(
      {
        text: offlineReply(),
        provider: 'mock',
        mock: true,
        providerError: {
          code: failure.code,
          status: failure.status,
          message: redactKey(failure.message, key),
        },
      },
      { status: 200 },
    );

  // 1) Bring-your-own-key providers
  if (provider === 'gemini' || provider === 'openai') {
    if (!key) {
      return offline({ code: 'bad_request', status: 400, message: 'No API key was sent.' });
    }
    if (key.length < API_KEY_MIN) {
      return offline({ code: 'bad_request', status: 400, message: 'That API key looks too short.' });
    }

    if (provider === 'gemini') {
      const requested = (body.model ?? '').trim() || GEMINI_DEFAULT_MODEL;
      // A key outlives the model id stored beside it, and a slow model should
      // not cost the user their answer. Try the requested id, then the current
      // default, then the fastest Flash-Lite, inside one overall budget so the
      // function cannot be killed mid-flight.
      const attempts: string[] = [];
      for (const candidate of [requested, GEMINI_DEFAULT_MODEL, GEMINI_FALLBACK_MODEL]) {
        if (candidate && !attempts.includes(candidate)) attempts.push(candidate);
      }
      const deadline = Date.now() + GEMINI_TOTAL_MS;
      let failure: ProviderFailure | null = null;
      for (const model of attempts) {
        const remaining = deadline - Date.now();
        if (remaining <= 1_000) break;
        try {
          const text = await callGemini(key, model, system, history, Math.min(GEMINI_ATTEMPT_MS, remaining));
          return NextResponse.json({
            text,
            provider: 'gemini',
            mock: false,
            ...(model === requested ? {} : { model }),
          });
        } catch (e) {
          const next = networkFailure(e);
          failure = next;
          // Only a dead model id or a model that ran out of time is worth
          // another attempt; a bad key or a quota error would fail again.
          if (next.code !== 'bad_model' && next.code !== 'timeout') break;
        }
      }
      return offline(
        failure ?? { code: 'upstream' as ProviderErrorCode, message: 'The provider could not be reached.' },
      );
    }

    const baseUrl = (body.baseUrl ?? '').trim() || DEFAULT_OPENAI_BASE;
    if (!isOpenAiBase(baseUrl)) {
      // The route is a proxy: an unvalidated host would be an SSRF hole.
      return NextResponse.json(
        {
          error: 'Unsupported provider host',
          code: 'bad_request',
          providerError: { code: 'bad_request', status: 400, message: 'That provider host is not supported.' },
        },
        { status: 400 },
      );
    }
    const model = (body.model ?? '').trim();
    if (!model) {
      return offline({ code: 'bad_request', status: 400, message: 'Pick a model in Settings first.' });
    }
    try {
      const text = await callOpenAiCompatible(key, baseUrl, model, system, history);
      return NextResponse.json({ text, provider: 'openai', mock: false });
    } catch (e) {
      return offline(networkFailure(e));
    }
  }

  // 2) Built-in Nexus AI
  try {
    const text = await callNexus(system, history);
    return NextResponse.json({ text, provider: 'nexus', mock: false });
  } catch {
    // 3) deterministic offline fallback. The built-in coach has no key to be
    // wrong about — but it also has no model behind it on a normal deploy, so
    // say that instead of leaving the user staring at an offline answer.
    return NextResponse.json({
      text: offlineReply(),
      provider: 'mock',
      mock: true,
      providerError: {
        code: 'not_configured',
        message: 'The built-in AI is not configured on this server. Add a Gemini or OpenAI key in Settings.',
      },
    });
  }
}
