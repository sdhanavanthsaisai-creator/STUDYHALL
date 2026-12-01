'use client';

/**
 * VoiceCommand — speak a schedule change, hear it back.
 *
 * Speech → text is the browser's own recogniser and the reply is spoken by
 * `speechSynthesis`; understanding is the local parser in `lib/nexus/voice.ts`.
 * No API key, no request, no bill.
 *
 * Support is not assumed. When there is no recogniser (Firefox, some WebViews,
 * a browser that blocks the service), the mic button opens an audio-capture
 * check instead: it proves the device works and says plainly that this browser
 * cannot transcribe, then puts the cursor in the typed field. Nothing hangs
 * silently, and a denied permission is explained rather than swallowed.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Mic, MicOff, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useNexus, useUI } from '@/lib/nexus/store';
import { usePopups } from '@/lib/nexus/popup-store';
import { resolveGpayNumber, underDevPopup } from '@/lib/nexus/popups';
import {
  canSpeak, createRecognizer, isTrustedWebActivity, micCheckSupported, runVoiceCommand, speak, speechSupported,
  startMicCheck, stopSpeaking, type MicCheck, type VoiceFailure, type VoiceResult,
} from '@/lib/nexus/voice';
import UnderDevDonateBanner from '@/components/nexus/under-dev-donate-banner';
import { cn } from '@/lib/utils';

const VOICE_DEV_KEY = 'nexusos:voice-dev-seen';

/**
 * The mic works but there is no speech engine. Inside the Android app that means
 * the page is not running in Chrome (a WebView fallback or another default
 * browser), so the fix is a browser change — not something an address bar can do.
 */
function noEngineExplanation(): string {
  return isTrustedWebActivity()
    ? 'This app opens the site without Chrome\u2019s speech engine. Update Chrome, set it as the default browser and reopen the app — or type the command below.'
    : 'This browser has no speech-to-text. Type the command below.';
}

const EXAMPLES = [
  'Add a task to finish the DBMS lab',
  'Add a DBMS lecture tomorrow at 10',
  'Add a Physics exam on Friday',
  'Add a task to revise graphs tonight',
  'What do I have tomorrow?',
];

export default function VoiceCommand() {
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [micChecking, setMicChecking] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [typed, setTyped] = useState('');
  const [result, setResult] = useState<VoiceResult | null>(null);
  const [failure, setFailure] = useState<VoiceFailure | null>(null);
  const recognizerRef = useRef<{ start: () => void; stop: () => void; abort: () => void } | null>(null);
  const checkRef = useRef<MicCheck | null>(null);
  const checkStartedRef = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  /** Drop the recording without leaving a message behind (used on close). */
  const releaseCheck = useCallback(() => {
    const check = checkRef.current;
    checkRef.current = null;
    setMicChecking(false);
    setLevel(0);
    setElapsed(0);
    if (check) void check.stop().catch(() => undefined);
  }, []);

  const close = useCallback(() => {
    recognizerRef.current?.abort();
    recognizerRef.current = null;
    setListening(false);
    releaseCheck();
    setOpen(false);
    stopSpeaking();
    // Once a session, after the panel closes: the same "under development" note
    // the Friends module shows, pointing at the existing /support flow. Pushed on
    // close so it never sits behind this dialog.
    try {
      if (!sessionStorage.getItem(VOICE_DEV_KEY)) {
        sessionStorage.setItem(VOICE_DEV_KEY, '1');
        const upi = resolveGpayNumber(useNexus.getState().settings);
        usePopups.getState().push(underDevPopup('voice', upi));
      }
    } catch {
      /* storage blocked — stay quiet rather than risk a repeat every time */
    }
  }, [releaseCheck]);

  // Opened from the AI drawer, the palette or anywhere else via one event.
  useEffect(() => {
    const onOpen = () => {
      setOpen(true);
      setResult(null);
      setFailure(null);
      setTranscript('');
    };
    window.addEventListener('nexus:voice-open', onOpen);
    return () => window.removeEventListener('nexus:voice-open', onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  useEffect(() => () => {
    recognizerRef.current?.abort();
    checkRef.current?.stop().catch(() => undefined);
    stopSpeaking();
  }, []);

  // Elapsed seconds while the mic check records. The start time is stamped when
  // capture begins, so the effect only subscribes to the clock.
  useEffect(() => {
    if (!micChecking) return;
    const started = checkStartedRef.current;
    const id = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 400);
    return () => window.clearInterval(id);
  }, [micChecking]);

  const apply = useCallback((text: string, spokeIt: boolean) => {
    const next = runVoiceCommand(text);
    setResult(next);
    if (spokeIt && canSpeak()) speak(`${next.headline}${next.detail ? `. ${next.detail}` : ''}`);
  }, []);

  const startCheck = useCallback(async () => {
    // Feedback is immediate: a pending permission prompt must never look dead.
    setPreparing(true);
    try {
      const check = await startMicCheck({
        onLevel: setLevel,
        onError: (next) => setFailure(next),
      });
      if (!check) return;
      checkRef.current = check;
      checkStartedRef.current = Date.now();
      setElapsed(0);
      setMicChecking(true);
    } finally {
      setPreparing(false);
    }
  }, []);

  const stopCheck = useCallback(async () => {
    const check = checkRef.current;
    checkRef.current = null;
    const seconds = check ? await check.stop() : 0;
    setMicChecking(false);
    setLevel(0);
    setElapsed(0);
    setFailure({
      code: 'unsupported',
      message: seconds > 0
        ? `Heard ${seconds}s of audio — the microphone works. ${noEngineExplanation()}`
        : `The microphone works. ${noEngineExplanation()}`,
    });
    inputRef.current?.focus();
  }, []);

  const startListening = () => {
    if (preparing) return;
    if (micChecking) {
      void stopCheck();
      return;
    }
    if (listening) {
      recognizerRef.current?.abort();
      recognizerRef.current = null;
      setListening(false);
      return;
    }
    setResult(null);
    setFailure(null);
    setTranscript('');

    if (!speechSupported()) {
      if (!micCheckSupported()) {
        setFailure({
          code: 'unsupported',
          message: isTrustedWebActivity()
            ? 'This app can neither recognise speech nor record audio. Update Chrome, set it as the default browser and reopen the app — or type the command instead.'
            : 'This browser can neither recognise speech nor record audio. Type the command instead.',
        });
        inputRef.current?.focus();
        return;
      }
      void startCheck();
      return;
    }

    const rec = createRecognizer({
      onPartial: (text) => setTranscript(text),
      onFinal: (text) => {
        setTranscript(text);
        apply(text, true);
      },
      onError: (next) => {
        setFailure(next);
        setListening(false);
      },
      onEnd: () => setListening(false),
    });
    if (!rec) {
      setFailure({
        code: 'unsupported',
        message: isTrustedWebActivity()
          ? 'This app has no speech recognition. Update Chrome, set it as the default browser and reopen the app — or type the command instead.'
          : 'This browser has no speech recognition. Type the command instead.',
      });
      inputRef.current?.focus();
      return;
    }
    recognizerRef.current = rec;
    setListening(true);
    rec.start();
  };

  const submitTyped = () => {
    const text = typed.trim();
    if (!text) return;
    setTyped('');
    setTranscript(text);
    apply(text, false);
  };

  if (!open) return null;

  const target = result?.target;
  const supported = speechSupported();
  const busy = listening || micChecking || preparing;

  return (
    <>
      <div className="fixed inset-0 z-[75] bg-black/30 backdrop-blur-[2px]" onClick={close} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Voice commands"
        className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)+4.75rem)] z-[76] mx-auto max-w-md overflow-hidden rounded-2xl border border-border/70 bg-background/95 shadow-[0_24px_70px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl sm:inset-x-auto sm:bottom-4 sm:right-6 sm:w-[26rem]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-muted-foreground">
            Voice · on device
          </p>
          <button
            type="button"
            onClick={close}
            aria-label="Close voice commands"
            className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3 p-3.5">
          {/* Says plainly that voice is still being built; never blocks the mic. */}
          <UnderDevDonateBanner feature="voice" compact />

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={startListening}
              aria-pressed={busy}
              aria-label={micChecking ? 'Stop recording' : listening ? 'Stop listening' : preparing ? 'Waiting for microphone' : 'Start listening'}
              className={cn(
                'relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                busy
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border/70 bg-foreground/[0.06] text-foreground hover:bg-foreground/[0.12]',
              )}
            >
              {busy ? <MicOff className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
              {busy && (
                <span className="absolute inset-0 animate-ping rounded-full border border-foreground/40" aria-hidden="true" />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" aria-live="polite">
                {preparing
                  ? 'Waiting for the microphone…'
                  : micChecking
                    ? 'Checking the mic…'
                    : listening
                      ? 'Listening…'
                      : transcript || 'Say or type a command'}
              </p>
              <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                {supported
                  ? 'Browser speech, parsed here — no key, no upload.'
                  : 'No speech engine here — mic check and typing still work.'}
              </p>
            </div>
          </div>

          {micChecking && (
            <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-2">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">Level</span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
                <span
                  className="block h-full rounded-full bg-foreground transition-[width] duration-75"
                  style={{ width: `${Math.round(level * 100)}%` }}
                />
              </span>
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{elapsed}s</span>
            </div>
          )}

          {listening && transcript && (
            <p className="rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1.5 text-xs text-muted-foreground">
              {transcript}
            </p>
          )}

          <div className="flex items-center gap-2">
            <Input
              ref={inputRef}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitTyped();
              }}
              placeholder="add a DBMS lecture tomorrow at 10"
              aria-label="Type a schedule command"
              className="h-9 flex-1 text-xs"
            />
            <Button size="sm" className="h-9 shrink-0" onClick={submitTyped} disabled={!typed.trim()}>
              Run
            </Button>
          </div>

          {failure && (
            <div className="rounded-lg border border-foreground/20 bg-foreground/[0.04] px-2.5 py-2 text-[11px] leading-snug">
              <p>{failure.message}</p>
              <button
                type="button"
                onClick={() => inputRef.current?.focus()}
                className="mt-1.5 font-medium underline underline-offset-4 transition-colors hover:text-foreground"
              >
                Type it instead →
              </button>
            </div>
          )}

          {result && (
            <div
              className={cn(
                'rounded-xl border p-2.5',
                result.ok ? 'border-border/60 bg-foreground/[0.04]' : 'border-dashed border-border/70',
              )}
            >
              <p className="flex items-start gap-1.5 text-xs font-medium">
                {result.ok && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span className="min-w-0">{result.headline}</span>
              </p>
              {result.detail && <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{result.detail}</p>}
              {result.items && result.items.length > 0 && (
                <ul className="mt-1.5 space-y-0.5">
                  {result.items.slice(0, 8).map((item) => (
                    <li key={item} className="truncate font-mono text-[11px] text-muted-foreground">{item}</li>
                  ))}
                </ul>
              )}
              {target && (
                <button
                  type="button"
                  onClick={() => {
                    useUI.getState().setActiveModule(target);
                    close();
                  }}
                  className="mt-2 text-[11px] underline underline-offset-4 transition-colors hover:text-foreground"
                >
                  Open {target} →
                </button>
              )}
            </div>
          )}

          {!result && (
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => {
                    setTranscript(example);
                    apply(example, false);
                  }}
                  className="rounded-full border border-border/70 bg-muted/40 px-2.5 py-1 text-[10.5px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                >
                  {example}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
