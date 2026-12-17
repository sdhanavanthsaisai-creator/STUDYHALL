'use client';

/**
 * AIDrawer — Study Hall Coach side sheet. Chat with the AI productivity coach;
 * falls back to the built-in deterministic coach when no provider is reachable.
 */

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import { Loader2, Mic, Sparkles, Trash2, TriangleAlert, Volume2, VolumeX } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import { useNexus, useUI } from '@/lib/nexus/store';
import { useEggTaps } from './easter-egg';
import { MarkdownMath } from './markdown-math';
import AiCompanionStage from './AiCompanionStage';
import type { CompanionMood } from '@/components/nexus/world/CharacterRig';
import { buildAiStats, mockCoachReply } from '@/lib/nexus/ai-context';
import { STATIONS, isStationId, type StationId } from '@/lib/nexus/station-personas';
import { cn } from '@/lib/utils';
import { createRecognizer, isTrustedWebActivity, probeMicrophone, speechSupported } from '@/lib/nexus/voice';
import {
  DEFAULT_OPENAI_BASE, GEMINI_DEFAULT_MODEL, PROVIDER_LABELS, normalizeApiKey, providerErrorMessage,
  providerLabelFor, type ProviderErrorCode,
} from '@/lib/nexus/ai-providers';

const QUICK_PROMPTS = [
  'Summarize my week',
  'Which subject am I neglecting?',
  "Generate tomorrow's study plan",
  'How can I improve my focus?',
] as const;

const MD_STYLES = [
  '[&_a]:text-primary [&_a]:underline',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[12px]',
  '[&_h1]:mb-1 [&_h1]:mt-3 [&_h1]:text-base [&_h1]:font-semibold',
  '[&_h2]:mb-1 [&_h2]:mt-3 [&_h2]:text-sm [&_h2]:font-semibold',
  '[&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:text-sm [&_h3]:font-semibold',
  '[&_li]:my-0.5',
  '[&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-4',
  '[&_p]:my-2 [&_p]:first:mt-0 [&_p]:last:mb-0',
  '[&_strong]:font-semibold [&_strong]:text-primary',
  '[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-4',
].join(' ');

function Markdown({ content }: { content: string }) {
  return <MarkdownMath content={content} className={MD_STYLES} />;
}

function EmptyChatState() {
  // Five quick taps on the spark are a hidden discovery.
  const onEggTap = useEggTaps('ai-coach');
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <button
        type="button"
        onClick={onEggTap}
        aria-label="Study Hall Coach logo"
        className="glow-soft flex h-14 w-14 items-center justify-center rounded-2xl bg-foreground/[0.08] text-foreground transition-transform duration-150 active:scale-95"
      >
        <Sparkles className="h-6 w-6" aria-hidden="true" />
      </button>
      <div>
        <p className="text-sm font-semibold">Meet Study Hall Coach</p>
        <p className="mt-1 text-xs text-muted-foreground">A coach that actually knows your live stats.</p>
      </div>
      <ul className="mt-1 space-y-1.5 text-left text-xs text-muted-foreground">
        <li className="flex items-start gap-2"><span className="text-primary" aria-hidden="true">•</span> Summarize your week and spot neglected subjects</li>
        <li className="flex items-start gap-2"><span className="text-primary" aria-hidden="true">•</span> Build tomorrow&rsquo;s study plan around your targets</li>
        <li className="flex items-start gap-2"><span className="text-primary" aria-hidden="true">•</span> Suggest focus, habit and DSA improvements</li>
      </ul>
      <p className="mt-2 max-w-[19rem] rounded-md border border-border/60 bg-muted/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
        Study Hall Coach is still in development, so it may make mistakes. Check its advice before you use it.
      </p>
    </div>
  );
}

export default function AIDrawer() {
  const open = useUI((s) => s.aiOpen);
  const setAiOpen = useUI((s) => s.setAiOpen);
  const chat = useNexus((s) => s.chat);
  const settings = useNexus((s) => s.settings);
  const addChat = useNexus((s) => s.addChat);
  const clearChat = useNexus((s) => s.clearChat);

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [providerError, setProviderError] = useState<{ code: ProviderErrorCode; message: string } | null>(null);
  const [dictating, setDictating] = useState(false);
  const [preparing, setPreparing] = useState(false);
  /** Active campus specialist persona (set by station buttons in Game Mode). */
  const [station, setStation] = useState<StationId | null>(null);
  const [companionOpen, setCompanionOpen] = useState(true);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [ttsSupported, setTtsSupported] = useState(false);
  const dictRef = useRef<{ start: () => void; stop: () => void; abort: () => void } | null>(null);
  const celebrateTimer = useRef<number | null>(null);
  const explainTimer = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const offlineToastedRef = useRef(false);
  const sendRef = useRef<(raw?: string) => Promise<void>>(() => Promise.resolve());

  const providerLabel =
    settings.aiProvider === 'gemini'
      ? `${PROVIDER_LABELS.gemini} · ${settings.geminiModel || GEMINI_DEFAULT_MODEL}`
      : settings.aiProvider === 'openai'
        ? `${providerLabelFor('openai', settings.openaiBaseUrl || DEFAULT_OPENAI_BASE)} · ${settings.openaiModel || 'pick a model'}`
        : `${PROVIDER_LABELS.nexus} · works offline`;
  const hasKey = Boolean(settings.geminiKey.trim() || settings.openaiKey.trim());
  const lastAssistant = [...chat].reverse().find((m) => m.role === 'assistant');
  const showAddKeyHint = !hasKey && lastAssistant && (lastAssistant.provider === 'mock' || lastAssistant.provider === 'offline');

  const openAiSettings = () => {
    useUI.getState().setAiOpen(false);
    useUI.getState().setActiveModule('settings');
    document.getElementById('nexus-main')?.scrollTo({ top: 0 });
  };

  // Auto-scroll to the newest message.
  useEffect(() => {
    if (!open) return;
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.length, loading, open]);

  // Keep the latest send reachable from event handlers.
  useEffect(() => {
    sendRef.current = send;
  });

  // ─── Campus specialist stations ─────────────────────────────────────────────
  // Building lecterns (and HUD buttons) dispatch `nexus:ai-station`; the
  // drawer opens with the persona engaged and asks the station's opening
  // question. Everything still rides the single BYOK coach pipeline.
  useEffect(() => {
    let askTimer = 0;
    const onStation = (e: Event) => {
      const detail = (e as CustomEvent<{ station: string }>).detail;
      if (!detail || !isStationId(detail.station)) return;
      setStation(detail.station);
      useUI.getState().setAiOpen(true);
      window.clearTimeout(askTimer);
      askTimer = window.setTimeout(() => {
        void sendRef.current(STATIONS[detail.station as StationId].question);
      }, 420);
    };
    window.addEventListener('nexus:ai-station', onStation);
    return () => {
      window.removeEventListener('nexus:ai-station', onStation);
      window.clearTimeout(askTimer);
    };
  }, []);

  // Leaving the drawer drops the persona — the next manual chat is general.
  useEffect(() => {
    if (!open) setStation(null);
  }, [open]);

  // Read-aloud is optional and only offered when the browser supports speech.
  useEffect(() => {
    setTtsSupported(typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined');
    return () => {
      window.clearTimeout(celebrateTimer.current ?? undefined);
      window.clearTimeout(explainTimer.current ?? undefined);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const markAssistantMood = (text: string) => {
    const praise = /(congrat|great job|well done|excellent|amazing|awesome|proud of|perfect|keep it up|milestone|🎉|🔥)/i.test(text);
    if (celebrateTimer.current) window.clearTimeout(celebrateTimer.current);
    if (explainTimer.current) window.clearTimeout(explainTimer.current);
    if (praise) {
      setExplaining(false);
      setCelebrate(true);
      celebrateTimer.current = window.setTimeout(() => setCelebrate(false), 4200);
    } else {
      setCelebrate(false);
      setExplaining(true);
      explainTimer.current = window.setTimeout(() => setExplaining(false), 5000);
    }
  };

  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeakingId(null);
  };

  const speakableText = (md: string) => md
    .replace(/```[\s\S]*?```/g, ' code block. ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#*_`>|$]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1500);

  const toggleSpeak = (id: string, content: string) => {
    if (!ttsSupported) return;
    if (speakingId === id) {
      stopSpeaking();
      return;
    }
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(speakableText(content));
      utter.lang = 'en-US';
      utter.rate = 1;
      utter.pitch = 1;
      utter.onend = () => setSpeakingId((cur) => (cur === id ? null : cur));
      utter.onerror = () => setSpeakingId((cur) => (cur === id ? null : cur));
      setSpeakingId(id);
      synth.speak(utter);
    } catch {
      setSpeakingId(null);
      toast.error('Read aloud is not available on this device');
    }
  };

  const send = async (raw?: string) => {
    const content = (raw ?? input).trim();
    if (!content || loading) return;
    // Sending ends dictation: the recogniser must not talk over the reply.
    dictRef.current?.abort();
    dictRef.current = null;
    setDictating(false);
    setInput('');
    setLoading(true);
    setProviderError(null);
    setCelebrate(false);
    setExplaining(false);
    stopSpeaking();
    addChat({ role: 'user', content });
    const userMsg = { role: 'user' as const, content };
    const history = [...chat, userMsg].slice(-10).map((m) => ({ role: m.role, content: m.content }));
    const isOpenAi = settings.aiProvider === 'openai';
    const providerKey = isOpenAi ? settings.openaiKey.trim() : settings.geminiKey.trim();
    // No key for the chosen provider is not a failure — answer from the offline
    // coach and point at Settings instead of reporting a provider error.
    if (settings.aiProvider !== 'nexus' && !providerKey) {
      const offlineText = mockCoachReply(content, buildAiStats(useNexus.getState()));
      addChat({ role: 'assistant', content: offlineText, provider: 'offline' });
      markAssistantMood(offlineText);
      setLoading(false);
      return;
    }
    try {
      const stats = buildAiStats(useNexus.getState());
      const res = await fetch('/api/ai/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: history,
          context: stats,
          provider: settings.aiProvider,
          apiKey: isOpenAi ? settings.openaiKey || undefined : settings.geminiKey || undefined,
          model: isOpenAi ? settings.openaiModel : settings.geminiModel,
          baseUrl: isOpenAi ? settings.openaiBaseUrl || DEFAULT_OPENAI_BASE : undefined,
          ...(station ? { station } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        text?: string;
        provider?: string;
        mock?: boolean;
        error?: string;
        retryAfter?: number;
        providerError?: { code?: ProviderErrorCode; message?: string };
      } | null;
      // Our own throttle, not the provider's: say so plainly and still answer
      // from the offline coach so the panel keeps working.
      if (res.status === 429) {
        const coolingText = mockCoachReply(
          content,
          buildAiStats(useNexus.getState()),
          'Too many messages just now — wait a moment and ask again.',
        );
        addChat({ role: 'assistant', content: coolingText, provider: 'offline' });
        markAssistantMood(coolingText);
        toast.error('Coach is cooling down', {
          description: data?.error ?? 'Too many messages just now. Try again in a moment.',
        });
        setLoading(false);
        return;
      }
      if (data?.providerError?.code) {
        setProviderError({ code: data.providerError.code, message: data.providerError.message ?? '' });
      }
      if (!res.ok && !data?.text) throw new Error(`Coach request failed (${res.status})`);
      if (!data?.text) throw new Error('Empty reply from coach');
      addChat({ role: 'assistant', content: data.text, provider: data.mock ? 'mock' : (data.provider ?? settings.aiProvider) });
      markAssistantMood(data.text);
    } catch {
      // Route missing / provider down → deterministic offline fallback.
      const text = mockCoachReply(
        content,
        buildAiStats(useNexus.getState()),
        'The coach service could not be reached — check your connection and try again.',
      );
      addChat({ role: 'assistant', content: text, provider: 'offline' });
      markAssistantMood(text);
      if (!offlineToastedRef.current) {
        offlineToastedRef.current = true;
        toast.info('Coach is in offline mode', { description: 'Using built-in replies. Add an AI key in Settings for full coaching.' });
      }
    } finally {
      setLoading(false);
    }
  };

  // ─── Dictation in the composer ─────────────────────────────────────────────
  // The same browser recogniser the voice panel uses (lib/nexus/voice.ts):
  // speech becomes text in the composer so it can be edited before sending.
  // Nothing is uploaded, no API key, no bill.
  const stopDictation = () => {
    dictRef.current?.abort();
    dictRef.current = null;
    setDictating(false);
  };

  const startDictation = async () => {
    if (dictating) {
      stopDictation();
      return;
    }
    if (!speechSupported()) {
      // No recogniser (some browsers, Android WebViews). The mic itself may be
      // fine, so probe it: the answer then says whether the device or the engine
      // is the problem, and in the Android app it does not send the user off to
      // a browser they cannot switch to from inside the app.
      setPreparing(true);
      try {
        const blocked = await probeMicrophone();
        if (blocked) {
          toast.error(blocked.message, { description: 'Type your question instead.' });
        } else if (isTrustedWebActivity()) {
          toast.error('Dictation is not available in this app', {
            description:
              'The microphone works, but this build has no speech-to-text. Type your question, or open Study Hall in Chrome to dictate.',
          });
        } else {
          toast.error('This browser has no speech recognition', {
            description: 'The microphone works — type your question, or dictate in Chrome or Edge.',
          });
        }
      } finally {
        setPreparing(false);
      }
      return;
    }
    // Keep whatever is already typed; spoken words are appended to it.
    const base = input.trim() ? `${input.trim()} ` : '';
    const rec = createRecognizer({
      onPartial: (text) => setInput(`${base}${text}`),
      onFinal: (text) => setInput(`${base}${text}`),
      onError: (failure) => {
        dictRef.current = null;
        setDictating(false);
        // Stopping on purpose — send, close, or a second tap — is not a failure.
        if (failure.code === 'aborted') return;
        toast.error(failure.message);
      },
      onEnd: () => {
        dictRef.current = null;
        setDictating(false);
      },
    });
    if (!rec) {
      toast.error('Dictation could not start', { description: 'Type your question instead.' });
      return;
    }
    dictRef.current = rec;
    setDictating(true);
    rec.start();
  };

  // Never leave the microphone hot or speech playing: closing releases both.
  useEffect(() => {
    if (open) return;
    dictRef.current?.abort();
    dictRef.current = null;
    setDictating(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeakingId(null);
  }, [open]);

  useEffect(() => () => {
    dictRef.current?.abort();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  const companionMood: CompanionMood = loading
    ? 'thinking'
    : speakingId
      ? 'talking'
      : celebrate
        ? 'celebrating'
        : explaining
          ? 'talking'
          : 'idle';

  const onTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <Sheet open={open} onOpenChange={setAiOpen}>
      <SheetContent side="right" className="glass-strong w-full gap-0 p-0 sm:w-[420px] sm:max-w-none">
        <SheetTitle className="sr-only">Study Hall Coach</SheetTitle>
        <SheetDescription className="sr-only">Chat with your AI productivity coach</SheetDescription>

        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border/60 p-4 pr-14">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background shadow-lg">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold tracking-tight">
                {station ? STATIONS[station].label : 'Study Hall Coach'}
              </p>
              <p className="truncate text-[11px] text-muted-foreground">
                {station ? `${STATIONS[station].short} station · ` : ''}{providerLabel}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => window.dispatchEvent(new CustomEvent('nexus:voice-open'))}
              aria-label="Voice command — add to your schedule"
            >
              <Mic className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => {
                if (!chat.length) return;
                stopSpeaking();
                clearChat();
                setProviderError(null);
                toast.success('Chat cleared');
              }}
              disabled={!chat.length}
              aria-label="Clear chat"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {providerError && (
          <div className="flex items-start gap-2 border-b border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-[11px] text-rose-200">
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="leading-relaxed">
                {providerErrorMessage(
                  providerError.code,
                  providerLabelFor(
                    settings.aiProvider === 'openai' ? 'openai' : 'gemini',
                    settings.openaiBaseUrl || DEFAULT_OPENAI_BASE,
                  ),
                )}
              </p>
              <button
                type="button"
                onClick={openAiSettings}
                className="mt-1 font-medium underline underline-offset-2"
              >
                Fix in Settings
              </button>
            </div>
          </div>
        )}

        {/* Companion stage — dockable and collapsible */}
        <div className="border-b border-border/60">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Study Companion</span>
            <button
              type="button"
              onClick={() => setCompanionOpen((v) => !v)}
              aria-expanded={companionOpen}
              data-testid="toggle-companion"
              className="rounded-full border border-border/70 px-2.5 py-1 text-[10px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              {companionOpen ? 'Hide Companion' : 'Show Companion'}
            </button>
          </div>
          {companionOpen && <AiCompanionStage mood={companionMood} className="h-40 sm:h-44" />}
        </div>

        {/* Messages */}
        {chat.length === 0 && !loading ? (
          <EmptyChatState />
        ) : (
          <ScrollArea className="slim-scroll min-h-0 flex-1">
            <div className="flex flex-col gap-3 p-4">
              {chat.map((m) => (
                <div key={m.id} className={cn('flex w-full', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                  <div
                    className={cn(
                      'max-w-[88%] px-3.5 py-2.5 text-sm leading-relaxed',
                      m.role === 'user'
                        ? 'rounded-2xl rounded-br-md border border-primary/20 bg-primary/15'
                        : 'glass rounded-2xl rounded-bl-md',
                    )}
                  >
                    {/* The user's own question can hold maths too, so both sides
                        go through the same Markdown + KaTeX renderer. */}
                    <Markdown content={m.content} />
                    {m.role === 'assistant' && ((m.provider === 'mock' || m.provider === 'offline') || ttsSupported) && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {(m.provider === 'mock' || m.provider === 'offline') && (
                          <Badge variant="outline" className="text-[9px] uppercase tracking-wider text-muted-foreground">
                            offline mode
                          </Badge>
                        )}
                        {ttsSupported && (
                          <button
                            type="button"
                            onClick={() => toggleSpeak(m.id, m.content)}
                            aria-pressed={speakingId === m.id}
                            aria-label={speakingId === m.id ? 'Mute read aloud' : 'Read aloud'}
                            data-testid={`ai-speak-${m.id}`}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors',
                              speakingId === m.id
                                ? 'border-primary/50 bg-primary/15 text-primary'
                                : 'border-border/70 text-muted-foreground hover:border-primary/40 hover:text-foreground',
                            )}
                          >
                            {speakingId === m.id ? <VolumeX className="h-3 w-3" aria-hidden="true" /> : <Volume2 className="h-3 w-3" aria-hidden="true" />}
                            {speakingId === m.id ? 'Mute' : 'Read Aloud'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {loading && (
                <div className="flex w-full justify-start">
                  <div className="glass flex items-center gap-1.5 rounded-2xl rounded-bl-md px-3.5 py-3" aria-label="Coach is typing">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary/70" style={{ animationDelay: `${i * 140}ms` }} />
                    ))}
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          </ScrollArea>
        )}

        {/* Quick prompts */}
        <div className="flex flex-wrap gap-1.5 border-t border-border/60 px-4 py-2.5">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={loading}
              onClick={() => void send(q)}
              className="rounded-full border border-border/70 bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        {showAddKeyHint && (
          <div className="flex items-center justify-between gap-2 border-t border-border/60 px-4 py-2 text-[11px] text-muted-foreground">
            <span>Add a key to use a real model</span>
            <button
              type="button"
              onClick={openAiSettings}
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Settings → AI
            </button>
          </div>
        )}

        {/* Input */}
        <div className="border-t border-border/60 p-3">
          <div className="flex items-end gap-2">
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                'h-9 w-9 shrink-0',
                dictating && 'bg-foreground text-background hover:bg-foreground hover:text-background',
              )}
              onClick={() => void startDictation()}
              disabled={loading || preparing}
              aria-pressed={dictating}
              aria-label={
                preparing ? 'Waiting for the microphone' : dictating ? 'Stop dictating' : 'Dictate your message'
              }
            >
              <Mic className={cn('h-4 w-4', dictating && 'animate-pulse')} aria-hidden="true" />
            </Button>
            <Textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onTextareaKeyDown}
              placeholder="Ask your coach anything…"
              aria-label="Message Study Hall Coach"
              disabled={loading}
              className="min-h-0 flex-1 resize-none text-sm"
            />
            <Button
              size="icon"
              className="glow-soft h-9 w-9 shrink-0"
              onClick={() => void send()}
              disabled={loading || !input.trim()}
              aria-label="Send message"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
            </Button>
          </div>
          <p className="mt-1.5 text-[10px] text-muted-foreground">
            {dictating ? (
              <>Listening — speak your question, then tap the mic again.</>
            ) : (
              <>
                <span className="kbd">Enter</span> to send · <span className="kbd">Shift</span>+<span className="kbd">Enter</span> for a
                new line · tap the mic to dictate
              </>
            )}
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
