'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { ClipboardPaste, Eye, EyeOff, ExternalLink, Loader2, PlugZap, Sparkles } from 'lucide-react';
import type { Settings } from '@/lib/nexus/types';
import { useNexus } from '@/lib/nexus/store';
import {
  API_KEY_MAX, API_KEY_MIN, DEFAULT_OPENAI_BASE, GEMINI_DEFAULT_MODEL, GEMINI_KEY_URL,
  GEMINI_MODEL_SUGGESTIONS, OPENAI_PRESETS, PROVIDER_LABELS, normalizeApiKey, presetForBase,
  providerErrorChip, providerErrorMessage, providerLabelFor, type OpenAiPreset, type ProviderErrorCode,
} from '@/lib/nexus/ai-providers';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type KeyStatus =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'ok' }
  | { kind: 'error'; code: ProviderErrorCode; message: string };

// Labels come from PROVIDER_LABELS so the picker, the coach header and the
// error sentences cannot drift apart; only the hints are local copy.
const PROVIDER_TILES: { id: Settings['aiProvider']; hint: string }[] = [
  { id: 'nexus', hint: 'Free offline replies. Add a key below for live answers.' },
  { id: 'gemini', hint: 'Bring your own free key. Kept in this tab, sent with each message.' },
  { id: 'openai', hint: 'Groq, OpenRouter or OpenAI — your key, your quota.' },
];

export default function AiCard() {
  const settings = useNexus((s) => s.settings);
  const setSetting = useNexus((s) => s.setSetting);
  const [showKey, setShowKey] = useState(false);
  const [status, setStatus] = useState<KeyStatus>({ kind: 'idle' });
  const [models, setModels] = useState<string[]>([]);

  const provider = settings.aiProvider;
  // The key fields stay reachable even while "Built-in coach" is selected —
  // pasting a key is what most people come here to do, and it should switch the
  // coach to live answers on its own.
  const keyProvider: 'gemini' | 'openai' =
    provider === 'openai'
      ? 'openai'
      : provider === 'gemini'
        ? 'gemini'
        : settings.openaiKey.trim() && !settings.geminiKey.trim()
          ? 'openai'
          : 'gemini';
  const isOpenAi = keyProvider === 'openai';
  const key = isOpenAi ? settings.openaiKey : settings.geminiKey;
  const model = isOpenAi ? settings.openaiModel : settings.geminiModel;
  const baseUrl = settings.openaiBaseUrl || DEFAULT_OPENAI_BASE;
  const preset = presetForBase(baseUrl);
  const label = providerLabelFor(keyProvider, baseUrl);
  const keyUrl = isOpenAi ? (preset?.keyUrl ?? 'https://platform.openai.com/api-keys') : GEMINI_KEY_URL;

  const setKey = (raw: string) => {
    setStatus({ kind: 'idle' });
    const { key: next, truncated } = normalizeApiKey(raw);
    if (truncated) {
      toast.info('Key trimmed', { description: `API keys are capped at ${API_KEY_MAX} characters.` });
    }
    setSetting({
      ...(isOpenAi ? { openaiKey: next } : { geminiKey: next }),
      // A key on its own is intent to use it: activate the provider so the next
      // message goes to the real model instead of the offline coach.
      ...(next.length >= API_KEY_MIN ? { aiProvider: keyProvider } : {}),
    });
  };

  const pasteKey = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        toast.info('Your clipboard is empty');
        return;
      }
      setKey(text);
      toast.success('Key pasted');
    } catch {
      toast.info('Clipboard unavailable', { description: 'Long-press the field and paste.' });
    }
  };

  const forgetKey = () => {
    setStatus({ kind: 'idle' });
    setModels([]);
    const otherKey = isOpenAi ? settings.geminiKey.trim() : settings.openaiKey.trim();
    setSetting({
      ...(isOpenAi ? { openaiKey: '' } : { geminiKey: '' }),
      ...(provider === keyProvider
        ? { aiProvider: otherKey ? (isOpenAi ? 'gemini' : 'openai') : 'nexus' }
        : {}),
    });
    toast.success(`${label} key removed from this tab`);
  };

  const check = async () => {
    const { key: clean } = normalizeApiKey(key);
    if (clean.length < API_KEY_MIN) {
      toast.error('Paste a key first');
      return;
    }
    setStatus({ kind: 'checking' });
    try {
      const res = await fetch('/api/ai/key-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: isOpenAi ? 'openai' : 'gemini',
          apiKey: clean,
          model,
          baseUrl: isOpenAi ? baseUrl : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: ProviderErrorCode;
        message?: string;
        models?: string[];
      };
      if (!data.ok) {
        const code = data.code ?? 'upstream';
        setStatus({ kind: 'error', code, message: data.message ?? 'The key could not be verified.' });
        return;
      }
      const list = Array.isArray(data.models) ? data.models : [];
      setModels(list);

      // A verified key becomes the active provider, and a model the provider
      // actually serves replaces a stale or empty one.
      const patch: Partial<Settings> = { aiProvider: isOpenAi ? 'openai' : 'gemini' };
      if (isOpenAi) {
        if (!model || (list.length > 0 && !list.includes(model))) {
          patch.openaiModel = list[0] ?? preset?.defaultModel ?? '';
        }
      } else if (!model || (list.length > 0 && !list.includes(model))) {
        patch.geminiModel =
          GEMINI_MODEL_SUGGESTIONS.find((m) => list.includes(m)) ?? list[0] ?? GEMINI_DEFAULT_MODEL;
      }
      setSetting(patch);
      setStatus({ kind: 'ok' });
      toast.success(`Connected to ${label}`);
    } catch {
      setStatus({ kind: 'error', code: 'upstream', message: 'Could not reach the provider from this device.' });
    }
  };

  const choosePreset = (next: OpenAiPreset) => {
    setStatus({ kind: 'idle' });
    setModels([]);
    setSetting({ openaiBaseUrl: next.baseUrl, openaiModel: next.defaultModel });
  };

  const chip =
    status.kind === 'checking'
      ? 'Checking…'
      : status.kind === 'ok'
        ? 'Connected'
        : status.kind === 'error'
          ? providerErrorChip(status.code)
          : key
            ? 'Not verified'
            : 'Not set';
  const chipTone =
    status.kind === 'ok'
      ? 'border-emerald-400/40 text-emerald-300'
      : status.kind === 'error'
        ? 'border-rose-400/40 text-rose-300'
        : 'border-border/60 text-muted-foreground';

  return (
    <section className="glass space-y-4 rounded-2xl p-5">
      <header className="flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-sm font-semibold tracking-tight">AI Coach</h2>
          <p className="text-[11px] text-muted-foreground">100% free — your key, or no key at all</p>
        </div>
      </header>

      <RadioGroup
        value={provider}
        onValueChange={(v) => {
          setStatus({ kind: 'idle' });
          setModels([]);
          setSetting({ aiProvider: v as Settings['aiProvider'] });
        }}
        className="grid gap-2 sm:grid-cols-3"
      >
        {PROVIDER_TILES.map((tile) => (
          <div
            key={tile.id}
            className={cn(
              'rounded-xl border p-3 transition-colors',
              provider === tile.id ? 'border-primary/50 bg-primary/5' : 'border-border/60 hover:border-primary/30',
            )}
          >
            <div className="flex items-start gap-2.5">
              <RadioGroupItem value={tile.id} id={`ai-${tile.id}`} className="mt-0.5" />
              <div className="min-w-0">
                <Label htmlFor={`ai-${tile.id}`} className="text-xs font-medium">{PROVIDER_LABELS[tile.id]}</Label>
                <p className="text-[11px] text-muted-foreground">{tile.hint}</p>
              </div>
            </div>
          </div>
        ))}
      </RadioGroup>

      <div className="space-y-3 rounded-xl border border-border/50 bg-muted/20 p-3">
        {provider === 'nexus' && (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Paste a key below — the coach switches from offline replies to live AI as soon as it is saved.
          </p>
        )}
        {isOpenAi && (
          <div className="space-y-1.5">
            <span className="text-xs font-medium">Provider</span>
            <div className="flex flex-wrap gap-1.5">
              {OPENAI_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => choosePreset(p)}
                  aria-pressed={baseUrl === p.baseUrl}
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors',
                    baseUrl === p.baseUrl
                      ? 'border-primary/50 bg-primary/10 text-foreground'
                      : 'border-border/60 text-muted-foreground hover:border-primary/30 hover:text-foreground',
                  )}
                >
                  {p.label}
                  <span className={cn('rounded px-1 text-[9px] uppercase tracking-wider', p.free ? 'text-emerald-400' : 'text-muted-foreground')}>
                    {p.free ? 'free' : 'paid'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="ai-key" className="text-xs">{label} API key</Label>
            <a
              href={keyUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 text-[11px] text-primary underline-offset-2 hover:underline"
            >
              Get a free key <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
          <div className="relative">
            <Input
              id="ai-key"
              type={showKey ? 'text' : 'password'}
              value={key}
              maxLength={API_KEY_MAX}
              onChange={(e) => setKey(e.target.value)}
              placeholder={isOpenAi ? 'gsk_… / sk-or-… / sk-…' : 'AIza…'}
              autoComplete="off"
              spellCheck={false}
              className="h-9 pr-9 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
            >
              {showKey ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2 text-[11px]" onClick={() => void pasteKey()}>
              <ClipboardPaste className="h-3 w-3" aria-hidden="true" /> Paste
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7 gap-1.5 px-2 text-[11px]"
              disabled={!key.trim()}
              onClick={forgetKey}
            >
              Forget
            </Button>
            <Badge variant="outline" className={cn('ml-auto text-[10px]', chipTone)}>{chip}</Badge>
          </div>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Kept in this tab's memory only — it is gone when you refresh, so reconnect it then. Sent with each coach
            message, through our server, to the provider you chose — never saved to your workspace, backups or storage.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ai-model" className="text-xs">Model</Label>
          {models.length > 0 ? (
            <Select
              value={model}
              onValueChange={(v) => setSetting(isOpenAi ? { openaiModel: v } : { geminiModel: v })}
            >
              <SelectTrigger id="ai-model" className="h-9 font-mono text-xs">
                <SelectValue placeholder="Pick a model" />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                {models.map((m) => (
                  <SelectItem key={m} value={m} className="font-mono text-xs">{m}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              id="ai-model"
              value={model}
              onChange={(e) => setSetting(isOpenAi ? { openaiModel: e.target.value } : { geminiModel: e.target.value })}
              placeholder={isOpenAi ? (preset?.defaultModel || 'model id') : GEMINI_DEFAULT_MODEL}
              className="h-9 font-mono text-xs"
              spellCheck={false}
            />
          )}
          <p className="text-[10px] text-muted-foreground">
            {models.length > 0
              ? 'Models listed by your key just now.'
              : isOpenAi
                ? 'Test the key to load the models it can use.'
                : 'Free-tier models include Gemini 3.8 Flash, 3.5 Flash-Lite and Gemma 4.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={status.kind === 'checking' || !key.trim()} onClick={() => void check()}>
            {status.kind === 'checking'
              ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              : <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />}
            Test &amp; save
          </Button>
        </div>
        {status.kind === 'error' && (
          <p className="rounded-lg border border-rose-400/30 bg-rose-500/5 p-2 text-[11px] text-rose-300">
            {providerErrorMessage(status.code, label)}
          </p>
        )}
      </div>
    </section>
  );
}
