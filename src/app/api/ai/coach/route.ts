import { NextResponse } from 'next/server';
import ZAI from 'z-ai-web-dev-sdk';
import type { AiStats } from '@/lib/nexus/types';
import { buildSystemPrompt, mockCoachReply } from '@/lib/nexus/ai-context';
import { STATIONS, isStationId } from '@/lib/nexus/station-personas';
import {
  ADD_AI_KEY_NOTE, API_KEY_MIN, DEFAULT_OPENAI_BASE, GEMINI_DEFAULT_MODEL, GEMINI_FALLBACK_MODEL, GEMINI_HOST,
  PROVIDER_UNREACHABLE, classifyProviderStatus, isOpenAiBase, normalizeApiKey, offlineCoachNote,
  providerLabelFor, redactKey,
  type ProviderErrorCode,
} from '@/lib/nexus/ai-providers';
import { LIMITS, limitFor, rateLimit, rateLimitMessage } from '@/lib/nexus/rate-limit';

export const runtime = 'nodejs';
// Two Gemini attempts of GEMINI_ATTEMPT_MS fit inside this with room to spare,
// so the platform never kills a request the route is still retrying.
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
  /** Optional campus specialist persona (see lib/nexus/station-personas). */
  station?: string;
}

const MAX_MESSAGES = 12;
const TIMEOUT_MS = 30_000;
/** Per-attempt ceiling for Gemini, whose thinking models can be slow to start. */
const GEMINI_ATTEMPT_MS = 20_000;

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
  return new ProviderFailure('upstream', undefined, PROVIDER_UNREACHABLE);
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
  // The snapshot is client-supplied. `buildSystemPrompt` re-validates the
  // onboarding slice (capped strings, known personas) before any prompt is built.
  const context = body.context;
  const lastUser = [...history].reverse().find((m) => m.role === 'user')?.content ?? '';

  if (!history.length) {
    return NextResponse.json({ error: 'messages[] required' }, { status: 400 });
  }

  const system = context
    ? buildSystemPrompt(context)
    : 'You are Study Hall Coach, a concise, encouraging study coach. Answer in under 200 words with markdown. For any maths, write LaTeX: $x^2$ inline, or $$…$$ on its own lines for a display formula.';

  // Specialist station persona (Clocktower Strategist, Gap Analyst, …).
  // The id is whitelisted; unknown values are ignored.
  const stationAddendum = isStationId(body.station) ? `\n\n${STATIONS[body.station].addendum}` : '';

  const provider = body.provider === 'gemini' ? 'gemini' : body.provider === 'openai' ? 'openai' : 'nexus';
  const { key } = normalizeApiKey(body.apiKey ?? '');
  const systemPrompt = system + stationAddendum;

  // No baseUrl: this route labels the family, not the specific vendor, so an
  // OpenAI-compatible key reads the same whichever host serves it.
  const providerLabel = providerLabelFor(provider);

  /** Offline answer used whenever a provider fails; the panel must never die. */
  const offlineReply = (note: string) =>
    context ? mockCoachReply(lastUser, context, note) : note;

  /** Provider failed: keep the panel alive with the offline answer, and say why. */
  const offline = (
    failure: { code: ProviderErrorCode; status?: number; message: string },
    /** Overrides the note for the cases that are about the key itself. */
    note?: string,
  ) =>
    NextResponse.json(
      {
        text: offlineReply(note ?? offlineCoachNote(failure.code, providerLabel)),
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
      return offline(
        { code: 'bad_request', status: 400, message: 'No API key was sent.' },
        ADD_AI_KEY_NOTE,
      );
    }
    if (key.length < API_KEY_MIN) {
      return offline(
        { code: 'bad_request', status: 400, message: 'That API key looks too short.' },
        'That key looks too short — paste the whole key in Settings → AI.',
      );
    }

    if (provider === 'gemini') {
      const requested = (body.model ?? '').trim() || GEMINI_DEFAULT_MODEL;
      const attempt = (model: string) => callGemini(key, model, systemPrompt, history, GEMINI_ATTEMPT_MS);

      try {
        return NextResponse.json({ text: await attempt(requested), provider: 'gemini', mock: false });
      } catch (e) {
        const failure = networkFailure(e);
        // A key outlives the model id stored beside it, a thinking model can run
        // past the attempt ceiling, and a model id can be temporarily unavailable
        // upstream. Each is worth exactly one retry on the model that fixes it:
        // the current default for a dead id, the quick one for a slow or failing
        // reply. A bad key or a spent quota would fail again, so those go
        // straight to the offline answer.
        // A 5xx is usually one overloaded model id, not a broken account: Google
        // serves 503 for the newest flash models while the older ones answer, so
        // it belongs in the same retry as a timeout.
        const retryModel =
          failure.code === 'timeout' || failure.code === 'upstream'
            ? GEMINI_FALLBACK_MODEL
            : failure.code === 'bad_model' && requested !== GEMINI_DEFAULT_MODEL
              ? GEMINI_DEFAULT_MODEL
              : null;
        // Retrying the model that just failed would be the same call twice.
        if (!retryModel || retryModel === requested) return offline(failure);
        try {
          return NextResponse.json({ text: await attempt(retryModel), provider: 'gemini', mock: false });
        } catch (retryError) {
          return offline(networkFailure(retryError));
        }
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
      const text = await callOpenAiCompatible(key, baseUrl, model, systemPrompt, history);
      return NextResponse.json({ text, provider: 'openai', mock: false });
    } catch (e) {
      return offline(networkFailure(e));
    }
  }

  // 2) Built-in Nexus AI
  try {
    const text = await callNexus(systemPrompt, history);
    return NextResponse.json({ text, provider: 'nexus', mock: false });
  } catch {
    // 3) deterministic offline fallback. The built-in coach has no key to be
    // wrong about — but it also has no model behind it on a normal deploy, so
    // say that instead of leaving the user staring at an offline answer.
    return offline({
      code: 'not_configured',
      message: `The built-in AI is not configured on this server. ${ADD_AI_KEY_NOTE}`,
    });
  }
}
