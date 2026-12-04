import { NextResponse } from 'next/server';
import ZAI from 'z-ai-web-dev-sdk';
import type { AiStats } from '@/lib/nexus/types';
import { buildSystemPrompt, mockCoachReply } from '@/lib/nexus/ai-context';
import {
  API_KEY_MIN, DEFAULT_OPENAI_BASE, GEMINI_DEFAULT_MODEL, GEMINI_HOST,
  classifyProviderStatus, isOpenAiBase, normalizeApiKey, redactKey,
  type ProviderErrorCode,
} from '@/lib/nexus/ai-providers';
import { LIMITS, limitFor, rateLimit, rateLimitMessage } from '@/lib/nexus/rate-limit';

export const runtime = 'nodejs';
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
          generationConfig: { temperature: 0.7, maxOutputTokens: 700 },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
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
      const model = (body.model ?? '').trim() || GEMINI_DEFAULT_MODEL;
      try {
        const text = await callGemini(key, model, system, history);
        return NextResponse.json({ text, provider: 'gemini', mock: false });
      } catch (e) {
        const failure = networkFailure(e);
        // A key outlives the model id stored beside it. Retry once on the
        // current default so a pasted key still gets a live answer.
        if (failure.code === 'bad_model' && model !== GEMINI_DEFAULT_MODEL) {
          try {
            const text = await callGemini(key, GEMINI_DEFAULT_MODEL, system, history);
            return NextResponse.json({ text, provider: 'gemini', mock: false, model: GEMINI_DEFAULT_MODEL });
          } catch (retry) {
            return offline(networkFailure(retry));
          }
        }
        return offline(failure);
      }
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
