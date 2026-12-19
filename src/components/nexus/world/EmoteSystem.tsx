'use client';

// ─── Emote wheel (desktop + phone) ────────────────────────────────────────────
// Opens from the HUD Emotes button, the E key in open space, or a 420ms
// long-press on the player character. Press 1–8, click a slice, or slide to a
// slice and release. Esc closes without playing.

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useNexus } from '@/lib/nexus/store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { clickTone } from '@/lib/nexus/feedback';
import { haptics as hapticFeedback } from '@/lib/nexus/haptics';
import { EMOTES, type AvatarEmoteId } from './CharacterRig';
import { playerRef, useWorldUI } from './world-store';
import { worldBurst } from './voxel-effects';
import { useIsTouchDevice } from './useMobileLandscape';

const RADIUS = 112; // px from the wheel centre (desktop)

export default function EmoteWheel() {
  const emoteOpen = useWorldUI((s) => s.emoteOpen);
  const setEmoteOpen = useWorldUI((s) => s.setEmoteOpen);
  const playEmote = useWorldUI((s) => s.playEmote);
  const pressSounds = useNexus((s) => s.settings.pressSounds);
  const haptics = useNexus((s) => s.settings.haptics);
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motion = useEffectiveMotion();
  const allowBurst = motion === 'full' && !reduce3d;
  const isTouch = useIsTouchDevice();
  const [armed, setArmed] = useState<AvatarEmoteId | null>(null);
  const wheelRef = useRef<HTMLDivElement>(null);
  const lastPlay = useRef(0);

  const trigger = (id: AvatarEmoteId) => {
    // A tap fires pointerup + click; play once.
    const now = performance.now();
    if (now - lastPlay.current < 250) return;
    lastPlay.current = now;
    const def = EMOTES.find((e) => e.id === id);
    setArmed(null);
    playEmote(id);
    if (pressSounds) clickTone(def?.accent === 'gold' ? 'success' : 'glass');
    hapticFeedback.emote();
    // Particle accent: gold / green bursts on the standard effects layer.
    // No decorative burst when 3D motion is calmed or stopped.
    if (allowBurst) {
      worldBurst(playerRef.x, playerRef.z, def?.accent === 'gold' ? 'gold' : def?.accent === 'green' ? 'green' : undefined);
    }
  };

  const close = () => {
    setArmed(null);
    setEmoteOpen(false);
  };

  useEffect(() => {
    if (!emoteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        if (pressSounds) clickTone('wood');
        return;
      }
      const def = EMOTES.find((m) => m.hotkey === e.key);
      if (def) {
        e.preventDefault();
        trigger(def.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // trigger/close read stable store actions and settings each call.
  }, [emoteOpen, setEmoteOpen, pressSounds, haptics, allowBurst]);

  if (!emoteOpen) return null;

  const hitTest = (clientX: number, clientY: number): AvatarEmoteId | null => {
    const rect = wheelRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    if (Math.hypot(dx, dy) < 28) return null;
    // Slice index: 0 is the top, increasing clockwise.
    const angle = Math.atan2(dy, dx) + Math.PI / 2;
    const norm = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const idx = Math.round(norm / (Math.PI / 4)) % EMOTES.length;
    return EMOTES[idx]?.id ?? null;
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-background/45 p-4 backdrop-blur-[2px]"
      data-hud
      role="dialog"
      aria-label="Emote wheel"
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div className="glass-strong relative rounded-3xl border border-foreground/12 p-3">
        <div className="mb-1 flex items-center justify-between gap-3 px-1">
          <p className="text-xs font-bold">Emotes</p>
          <button
            type="button"
            onClick={close}
            className="grid h-9 w-9 place-items-center rounded-full border border-foreground/15"
            aria-label="Close emote wheel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mb-2 px-1 text-[10px] text-muted-foreground">
          {isTouch ? 'Tap a slice to play the emote.' : (
            <>
              Press <span className="kbd">1</span>–<span className="kbd">8</span> or click a slice. <span className="kbd">Esc</span> closes.
            </>
          )}
        </p>
        <div
          ref={wheelRef}
          className="relative mx-auto h-[17rem] w-[17rem] touch-none select-none sm:h-[19rem] sm:w-[19rem]"
          onPointerMove={(e) => {
            if (e.pointerType === 'touch' && e.buttons !== 1) return;
            setArmed(hitTest(e.clientX, e.clientY));
          }}
          onPointerUp={(e) => {
            const id = hitTest(e.clientX, e.clientY) ?? armed;
            if (id) trigger(id);
            setArmed(null);
          }}
        >
          <div className="pointer-events-none absolute left-1/2 top-1/2 grid h-20 w-20 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-foreground/12 bg-background/60 text-center">
            <span className="text-[10px] font-semibold text-muted-foreground">
              {armed ? EMOTES.find((m) => m.id === armed)?.label : 'Pick emote'}
            </span>
          </div>
          {EMOTES.map((em, i) => {
            const angle = (i / EMOTES.length) * Math.PI * 2 - Math.PI / 2;
            const x = Math.cos(angle) * RADIUS;
            const y = Math.sin(angle) * RADIUS;
            const active = armed === em.id;
            return (
              <button
                key={em.id}
                type="button"
                onClick={() => trigger(em.id)}
                onPointerEnter={(e) => { if (e.pointerType === 'mouse') setArmed(em.id); }}
                className={`absolute left-1/2 top-1/2 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border text-center transition-transform ${active ? 'scale-110 border-emerald-400/70 bg-emerald-400/20' : 'border-foreground/15 bg-background/70 hover:bg-foreground/10'}`}
                // Inline position beats the global [data-press] relative rule.
                style={{ position: 'absolute', marginLeft: x, marginTop: y }}
                aria-label={`${em.label} (${em.hotkey})`}
                aria-pressed={active}
              >
                <span className="text-lg leading-none" aria-hidden="true">{em.icon}</span>
                <span className="mt-0.5 block max-w-[3.6rem] truncate text-[9px] font-semibold leading-tight">{em.label}</span>
                <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-foreground text-[9px] font-bold text-background">{em.hotkey}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
