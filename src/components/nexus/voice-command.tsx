'use client';

/**
 * VoiceCommand — speak a schedule change, hear it back.
 *
 * Speech → text is the browser's own recogniser and the reply is spoken by
 * `speechSynthesis`; understanding is the local parser in `lib/nexus/voice.ts`.
 * No API key, no request, no bill. Browsers without a recogniser (some Android
 * WebViews) fall back to typing the same sentence into the box.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, MicOff, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useUI } from '@/lib/nexus/store';
import {
  canSpeak, createRecognizer, runVoiceCommand, speak, speechSupported, stopSpeaking,
  type VoiceResult,
} from '@/lib/nexus/voice';
import { cn } from '@/lib/utils';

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
  const [transcript, setTranscript] = useState('');
  const [typed, setTyped] = useState('');
  const [result, setResult] = useState<VoiceResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const recognizerRef = useRef<{ start: () => void; stop: () => void } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const close = useCallback(() => {
    recognizerRef.current?.stop();
    recognizerRef.current = null;
    setListening(false);
    setOpen(false);
    stopSpeaking();
  }, []);

  // Opened from the AI drawer, the palette or anywhere else via one event.
  useEffect(() => {
    const onOpen = () => {
      setOpen(true);
      setResult(null);
      setNotice(null);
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
    recognizerRef.current?.stop();
    stopSpeaking();
  }, []);

  const apply = useCallback((text: string, spokeIt: boolean) => {
    const next = runVoiceCommand(text);
    setResult(next);
    if (spokeIt && canSpeak()) speak(`${next.headline}${next.detail ? `. ${next.detail}` : ''}`);
  }, []);

  const startListening = () => {
    if (listening) {
      recognizerRef.current?.stop();
      return;
    }
    setResult(null);
    setNotice(null);
    setTranscript('');
    const rec = createRecognizer({
      onPartial: (text) => setTranscript(text),
      onFinal: (text) => {
        setTranscript(text);
        apply(text, true);
      },
      onError: (error) => setNotice(error),
      onEnd: () => setListening(false),
    });
    if (!rec) {
      setNotice('This browser has no speech recognition. Type the command instead.');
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

  return (
    <>
      <div className="fixed inset-0 z-[75] bg-black/30 backdrop-blur-[2px]" onClick={close} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Voice commands"
        className="fixed inset-x-3 bottom-4 z-[76] mx-auto max-w-md overflow-hidden rounded-2xl border border-border/70 bg-background/95 shadow-[0_24px_70px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl sm:inset-x-auto sm:right-6 sm:w-[26rem]"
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
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={startListening}
              aria-pressed={listening}
              aria-label={listening ? 'Stop listening' : 'Start listening'}
              className={cn(
                'relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                listening
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border/70 bg-foreground/[0.06] text-foreground hover:bg-foreground/[0.12]',
              )}
            >
              {listening ? <MicOff className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
              {listening && (
                <span className="absolute inset-0 animate-ping rounded-full border border-foreground/40" aria-hidden="true" />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" aria-live="polite">
                {listening ? 'Listening…' : transcript || 'Say or type a command'}
              </p>
              <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                {supported
                  ? 'Browser speech, parsed here — no key, no upload.'
                  : 'No microphone here — typing works the same.'}
              </p>
            </div>
          </div>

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

          {notice && (
            <p className="rounded-lg border border-foreground/20 bg-foreground/[0.04] px-2.5 py-1.5 text-[11px] leading-snug">
              {notice}
            </p>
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
