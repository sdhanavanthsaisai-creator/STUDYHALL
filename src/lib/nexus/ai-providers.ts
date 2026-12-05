/**
 * AI provider constants shared by the settings UI and the API routes.
 *
 * Bring-your-own-key: the user's key is stored on their device and travels only
 * with the request that uses it (device → our route → the chosen provider), and
 * is never persisted server-side. Everything here is public information (hosts,
 * model ids, links) — no secrets live in this module.
 */

export type AiProviderId = 'nexus' | 'gemini' | 'openai';

export type ProviderErrorCode =
  | 'invalid_key'
  | 'quota'
  | 'rate_limit'
  | 'bad_model'
  | 'timeout'
  | 'upstream'
  | 'bad_request'
  | 'not_configured';

// ─── Gemini ───────────────────────────────────────────────────────────────────
/**
 * The one "you have no key" sentence: the offline reply's footer, the coach
 * route's missing-key fallback and the settings-facing copy all read it here so
 * the wording cannot drift between them.
 */
export const ADD_AI_KEY_NOTE = 'Add a Gemini or OpenAI key in Settings → AI for live coaching.';

export const GEMINI_HOST = 'generativelanguage.googleapis.com';
export const GEMINI_DEFAULT_MODEL = 'gemini-3.8-flash';
/**
 * Fastest chat model, used when the primary one runs out of its time budget.
 * Thinking is minimal by default here, so it answers in a couple of seconds.
 */
export const GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey';

/** Verified against ai.google.dev/gemini-api/docs/models (December 2026). */
export const GEMINI_MODEL_SUGGESTIONS = [
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemma-4-31b-it',
  'gemma-4-26b-a4b-it',
];

/** Model ids that have been retired; stored keys pointing at these are healed. */
export const RETIRED_GEMINI_MODELS = new Set([
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
]);

// ─── OpenAI-compatible ────────────────────────────────────────────────────────
export const OPENAI_BASES = [
  'https://api.openai.com/v1',
  'https://api.groq.com/openai/v1',
  'https://openrouter.ai/api/v1',
] as const;
export type OpenAiBase = (typeof OPENAI_BASES)[number];

export const DEFAULT_OPENAI_BASE: OpenAiBase = 'https://api.openai.com/v1';
export const OPENROUTER_BASE: OpenAiBase = 'https://openrouter.ai/api/v1';

export interface OpenAiPreset {
  id: 'groq' | 'openrouter' | 'openai';
  label: string;
  baseUrl: OpenAiBase;
  /** Written when the preset is chosen; '' means "resolve from the live model list". */
  defaultModel: string;
  keyUrl: string;
  free: boolean;
}

export const OPENAI_PRESETS: OpenAiPreset[] = [
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-20b',
    keyUrl: 'https://console.groq.com/keys',
    free: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: OPENROUTER_BASE,
    defaultModel: 'openrouter/free',
    keyUrl: 'https://openrouter.ai/keys',
    free: true,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: DEFAULT_OPENAI_BASE,
    defaultModel: '',
    keyUrl: 'https://platform.openai.com/api-keys',
    free: false,
  },
];

// ─── Key hygiene ──────────────────────────────────────────────────────────────
export const API_KEY_MAX = 256;
export const API_KEY_MIN = 20;

/** Trim, drop a pasted "Bearer " prefix, and cap the length. */
export function normalizeApiKey(raw: string): { key: string; truncated: boolean } {
  const trimmed = (raw ?? '').trim().replace(/^bearer\s+/i, '').trim();
  const truncated = trimmed.length > API_KEY_MAX;
  return { key: truncated ? trimmed.slice(0, API_KEY_MAX) : trimmed, truncated };
}

export function isOpenAiBase(value: string): value is OpenAiBase {
  return (OPENAI_BASES as readonly string[]).includes(value);
}

export function presetForBase(base: string): OpenAiPreset | undefined {
  return OPENAI_PRESETS.find((p) => p.baseUrl === base);
}

/**
 * Display names for each provider.
 *
 * These are the words the user sees in the settings picker, the coach header
 * and every error sentence, so they live here once rather than being retyped in
 * each of those places.
 */
export const PROVIDER_LABELS: Record<AiProviderId, string> = {
  nexus: 'Built-in coach',
  gemini: 'Gemini',
  openai: 'OpenAI-compatible',
};

export function providerLabelFor(provider: AiProviderId, baseUrl?: string): string {
  if (provider === 'gemini') return PROVIDER_LABELS.gemini;
  if (provider === 'openai') return presetForBase(baseUrl ?? '')?.label ?? PROVIDER_LABELS.openai;
  return PROVIDER_LABELS.nexus;
}

/** Strip any accidental echo of the key out of a message before it leaves the server. */
export function redactKey(message: string, key: string): string {
  if (!key || key.length < 8) return message;
  return message.split(key).join('••••');
}

// ─── Error vocabulary ─────────────────────────────────────────────────────────
/** The sentence a network-level failure carries, in every AI route. */
export const PROVIDER_UNREACHABLE = 'The provider could not be reached.';

/** Reused by the two statuses that both mean "this key is not accepted". */
const INVALID_KEY_MESSAGE = 'The provider rejected this key.';
/** Reused by the 400 and 404 branches, which both mean "no such model here". */
const BAD_MODEL_MESSAGE = 'That model is not available for this key.';

export function classifyProviderStatus(
  status: number,
  body: string,
): { code: ProviderErrorCode; message: string } {
  const detail = body || '';
  if (status === 401 || status === 403) {
    return { code: 'invalid_key', message: INVALID_KEY_MESSAGE };
  }
  // Google answers a bad key with 400 INVALID_ARGUMENT rather than 401.
  if (/api[\s_-]?key|invalid[\s_-]*key|unauthenticated|permission/i.test(detail)) {
    return { code: 'invalid_key', message: INVALID_KEY_MESSAGE };
  }
  if (status === 429) {
    return /quota|billing|credit|exhaust/i.test(detail)
      ? { code: 'quota', message: 'The provider reports no quota left for this key.' }
      : { code: 'rate_limit', message: 'The provider is rate-limiting this key.' };
  }
  if (status === 404) {
    return { code: 'bad_model', message: BAD_MODEL_MESSAGE };
  }
  if (status === 400 || status === 422) {
    return /model/i.test(detail)
      ? { code: 'bad_model', message: BAD_MODEL_MESSAGE }
      : { code: 'bad_request', message: 'The provider rejected the request.' };
  }
  if (status >= 500) {
    return { code: 'upstream', message: 'The provider is having trouble.' };
  }
  return { code: 'upstream', message: 'The provider call failed.' };
}

/** Sentence shown in the coach drawer; `label` is the provider's display name. */
export function providerErrorMessage(code: ProviderErrorCode, label: string): string {
  switch (code) {
    case 'invalid_key':
      return `${label} rejected this key — check it in Settings.`;
    case 'quota':
      return `Your ${label} key is out of quota. Use another key or wait for the reset.`;
    case 'rate_limit':
      return `${label} is rate-limiting this key. Try again in a minute.`;
    case 'bad_model':
      return `That model isn't available on this ${label} key — pick another in Settings.`;
    case 'timeout':
      return `${label} didn't answer in time.`;
    case 'not_configured':
      return 'No live AI is set up yet — paste your key in Settings → AI and the coach answers for real.';
    default:
      return 'The AI provider is having trouble. The offline coach answered instead.';
  }
}

/**
 * Closing line of the offline coach reply.
 *
 * The offline answer is what the user actually reads when a provider call
 * fails, so its footer has to name that failure instead of always asking for a
 * key — a rejected key means "replace this key", not "add one".
 */
export function offlineCoachNote(code: ProviderErrorCode, label: string): string {
  switch (code) {
    case 'invalid_key':
      return `Your ${label} key was rejected — replace it in Settings → AI.`;
    case 'quota':
      return `Your ${label} key is out of quota — check your plan or use another key.`;
    case 'rate_limit':
      return `${label} is rate-limiting this key — try again in a minute.`;
    case 'bad_model':
      return `That model isn't available — pick another in Settings → AI.`;
    case 'timeout':
      return `${label} didn't answer in time — send that again.`;
    case 'not_configured':
      return ADD_AI_KEY_NOTE;
    default:
      return `The ${label} call failed — the offline coach answered instead.`;
  }
}

/** Short status chip label for the settings card. */
export function providerErrorChip(code: ProviderErrorCode): string {
  switch (code) {
    case 'invalid_key':
      return 'Invalid key';
    case 'quota':
      return 'Quota reached';
    case 'rate_limit':
      return 'Slow down';
    case 'bad_model':
      return 'Model unavailable';
    case 'not_configured':
      return 'No live AI';
    default:
      return 'Unreachable';
  }
}
