'use client';

/**
 * WatchView — a small in-app player for a YouTube link.
 *
 * The point of the first spike: keep the lecture inside Study Hall and let a
 * doubt go to the coach with the video title and the current timestamp. The
 * player is YouTube's own embed, driven by the IFrame Player API, so the app
 * can read the position. Nothing is downloaded, proxied or re-hosted.
 */

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, Sparkles, Youtube } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useNexus } from '@/lib/nexus/store';
import { buildAiStats } from '@/lib/nexus/ai-context';
import { DEFAULT_OPENAI_BASE } from '@/lib/nexus/ai-providers';
import { clockTime } from '@/lib/nexus/youtube';
import { MarkdownMath } from './markdown-math';

export interface WatchTarget {
  videoId: string;
  title: string;
  url: string;
}

// ─── YouTube IFrame Player API, loaded once ──────────────────────────────────
interface YTPlayer {
  getCurrentTime: () => number;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (host: HTMLElement, options: Record<string, unknown>) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;

/** Resolves with the API namespace; rejects if the script does not arrive. */
function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const finish = () => {
      if (window.YT) resolve(window.YT);
      else reject(new Error('YouTube player did not start'));
    };
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      finish();
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => reject(new Error('YouTube player could not load'));
    document.head.appendChild(script);
    window.setTimeout(finish, 12_000);
  }).catch((e: unknown) => {
    apiPromise = null;
    throw e;
  });
  return apiPromise;
}

interface Doubt {
  id: string;
  question: string;
  answer: string;
}

export function WatchView({ video, onClose }: { video: WatchTarget; onClose: () => void }) {
  const addChat = useNexus((s) => s.addChat);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [doubts, setDoubts] = useState<Doubt[]>([]);

  // Create the player, and tear it down without leaving a frame behind.
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setFailed(null);
    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current) return;
        playerRef.current = new YT.Player(hostRef.current, {
          videoId: video.videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => setReady(true),
            onError: () => setFailed('This video does not allow embedded playback.'),
          },
        });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        // Keep the real reason: a blocked script and a refused video look the
        // same to the user, and the two need different fixes.
        setFailed(e instanceof Error ? e.message : 'The YouTube player could not load. Check your connection.');
      });
    return () => {
      cancelled = true;
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, [video.videoId]);

  // Read the position twice a second while the player is alive.
  useEffect(() => {
    if (!ready) return;
    const timer = window.setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      setSeconds(Math.floor(player.getCurrentTime()));
    }, 500);
    return () => window.clearInterval(timer);
  }, [ready]);

  const ask = async () => {
    const text = question.trim();
    if (!text || asking) return;
    const stamp = clockTime(seconds);
    const content = `While watching “${video.title}” at ${stamp}: ${text}`;
    addChat({ role: 'user', content });
    setQuestion('');
    setAsking(true);
    const state = useNexus.getState();
    const settings = state.settings;
    const isOpenAi = settings.aiProvider === 'openai';
    const history = state.chat.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    try {
      const res = await fetch('/api/ai/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: history,
          context: buildAiStats(state),
          provider: settings.aiProvider,
          apiKey: isOpenAi ? settings.openaiKey || undefined : settings.geminiKey || undefined,
          model: isOpenAi ? settings.openaiModel : settings.geminiModel,
          baseUrl: isOpenAi ? settings.openaiBaseUrl || DEFAULT_OPENAI_BASE : undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as { text?: string; provider?: string; mock?: boolean } | null;
      if (!data?.text) throw new Error('Empty reply');
      addChat({ role: 'assistant', content: data.text, provider: data.mock ? 'mock' : (data.provider ?? settings.aiProvider) });
      setDoubts((list) => [{ id: `${Date.now()}`, question: content, answer: data.text as string }, ...list].slice(0, 3));
    } catch {
      toast.error('The coach did not answer', {
        description: 'Check your connection, or ask again from the AI Coach panel.',
      });
    } finally {
      setAsking(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-start gap-2 pr-6 text-base">
            <Youtube className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" aria-hidden="true" />
            <span className="min-w-0 break-words">{video.title}</span>
          </DialogTitle>
          <DialogDescription>
            Watching inside Study Hall. The coach sees this title and the time you ask at.
          </DialogDescription>
        </DialogHeader>

        {/* The player replaces this host element with its own iframe. */}
        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border/60 bg-black">
          <div ref={hostRef} className="h-full w-full" />
          {failed && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/90 p-4 text-center">
              <p className="text-xs text-muted-foreground">{failed}</p>
              <a
                href={video.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <ExternalLink className="h-3 w-3" /> Open on YouTube
              </a>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-2">
          <p className="text-xs text-muted-foreground">
            {ready ? (
              <>
                Now at <span className="font-mono text-sm font-semibold text-foreground">{clockTime(seconds)}</span> — a doubt
                is sent with this time.
              </>
            ) : failed ? (
              'The player is unavailable. A doubt is still sent with this video’s title.'
            ) : (
              'Starting the player…'
            )}
          </p>
          <a
            href={video.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <ExternalLink className="h-3 w-3" /> Full screen on YouTube
          </a>
        </div>

        <div className="space-y-2">
          <Textarea
            rows={2}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void ask();
              }
            }}
            placeholder="Ask a doubt about this moment…"
            aria-label="Ask a doubt about this video"
            disabled={asking}
            className="min-h-0 resize-none text-sm"
          />
          <div className="flex justify-end">
            <Button size="sm" onClick={() => void ask()} disabled={asking || !question.trim()}>
              {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Ask coach
            </Button>
          </div>
        </div>

        {doubts.map((d) => (
          <div key={d.id} className="glass space-y-2 rounded-xl p-3">
            <MarkdownMath
              content={d.question}
              className="text-xs font-medium text-muted-foreground [&_p]:my-0"
            />
            <MarkdownMath content={d.answer} className="text-sm [&_p]:my-1" />
          </div>
        ))}
      </DialogContent>
    </Dialog>
  );
}
