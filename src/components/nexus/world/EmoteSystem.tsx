'use client';

// ─── Emote picker (desktop + phone) ───────────────────────────────────────────
// A compact floating tray anchored above the Emote button in the bottom-right
// action cluster. Opens from the Emote button, the E key in open space, the G
// key anywhere, or a 420ms long-press on the player character. Pick an option
// (or press 1–8) to play it and close the tray. Outside click, Escape, or the
// Emote button again dismisses it without playing.

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useNexus } from '@/lib/nexus/store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { clickTone } from '@/lib/nexus/feedback';
import { haptics as hapticFeedback } from '@/lib/nexus/haptics';
import { EMOTES, type AvatarEmoteId } from './CharacterRig';
import { playerRef, useWorldUI } from './world-store';
import { worldBurst } from './voxel-effects';

export default function EmoteWheel() {
  const emoteOpen = useWorldUI((s) => s.emoteOpen);
  const setEmoteOpen = useWorldUI((s) => s.setEmoteOpen);
  const playEmote = useWorldUI((s) => s.playEmote);
  const emote = useWorldUI((s) => s.emote);
  const pressSounds = useNexus((s) => s.settings.pressSounds);
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motionLevel = useEffectiveMotion();
  const allowBurst = motionLevel === 'full' && !reduce3d;
  const trayRef = useRef<HTMLDivElement>(null);
  const lastPlay = useRef(0);
  const [now, setNow] = useState(() => performance.now());

  // Refresh the active-emote highlight while the tray is open.
  useEffect(() => {
    if (!emoteOpen) return;
    const id = window.setInterval(() => setNow(performance.now()), 200);
    return () => window.clearInterval(id);
  }, [emoteOpen]);

  const trigger = (id: AvatarEmoteId) => {
    // A tap fires pointerup + click; play once.
    const t = performance.now();
    if (t - lastPlay.current < 250) return;
    lastPlay.current = t;
    const def = EMOTES.find((e) => e.id === id);
    playEmote(id); // also closes the tray
    setNow(t);
    if (pressSounds) clickTone(def?.accent === 'gold' ? 'success' : 'glass');
    hapticFeedback.emote();
    // Particle accent: gold / green bursts on the standard effects layer.
    // No decorative burst when 3D motion is calmed or stopped.
    if (allowBurst && motionLevel === 'full' && !reduce3d) {
      worldBurst(playerRef.x, playerRef.z, def?.accent === 'gold' ? 'gold' : def?.accent === 'green' ? 'green' : undefined);
    }
  };

  const close = () => setEmoteOpen(false);

  // Escape closes; 1–8 play. Outside pointerdown dismisses without stealing
  // the Emote button's own toggle (marked with data-emote-toggle).
  useEffect(() => {
    if (!emoteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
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
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (trayRef.current?.contains(target)) return;
      if (target.closest('[data-emote-toggle]')) return; // the button toggles itself
      close();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
    // trigger/close read stable store actions and settings each call.
  }, [emoteOpen, pressSounds, allowBurst, motionLevel, reduce3d]);

  const activeId = emote && now - emote.start >= 0 && now - emote.start < 4000 ? emote.id : null;
  const activeDef = activeId ? EMOTES.find((e) => e.id === activeId) : null;

  return (
    <AnimatePresence>
      {emoteOpen && (
        <motion.div
          key="emote-tray"
          ref={trayRef}
          data-hud
          data-testid="emote-menu"
          role="dialog"
          aria-label="Emote picker"
          initial={{ opacity: 0, y: 10, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          style={{ transformOrigin: 'bottom right' }}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerMove={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="glass-strong pointer-events-auto fixed bottom-[calc(env(safe-area-inset-bottom,0px)+10.6rem)] right-[calc(env(safe-area-inset-right,0px)+0.55rem)] z-[70] w-[min(15.5rem,calc(100vw-1.5rem))] touch-none select-none rounded-3xl border border-foreground/15 p-2 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 px-1.5 pb-1.5">
            <p className="text-[11px] font-black uppercase tracking-[0.14em] text-muted-foreground">
              {activeDef ? `Playing · ${activeDef.short}` : 'Emotes'}
            </p>
            <span className="hidden text-[9px] text-muted-foreground sm:inline">
              <span className="kbd">1</span>–<span className="kbd">8</span> · <span className="kbd">Esc</span>
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {EMOTES.map((em) => {
              const active = activeId === em.id;
              return (
                <button
                  key={em.id}
                  type="button"
                  data-testid={`emote-option-${em.id}`}
                  onClick={(e) => { e.stopPropagation(); trigger(em.id); }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`relative grid min-h-[3.6rem] place-items-center gap-0.5 rounded-2xl border px-1 py-1.5 text-center transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/60 ${
                    active
                      ? 'scale-[1.03] border-emerald-400/70 bg-emerald-400/20'
                      : 'border-foreground/12 bg-background/60 hover:border-foreground/30 hover:bg-foreground/10'
                  }`}
                  aria-label={`${em.label} (${em.hotkey})`}
                  aria-pressed={active}
                >
                  <span className="text-lg leading-none" aria-hidden="true">{em.icon}</span>
                  <span className="block max-w-full truncate text-[9px] font-bold leading-tight">{em.short}</span>
                  <span className="absolute right-1 top-1 grid h-3.5 w-3.5 place-items-center rounded-full bg-foreground/80 text-[8px] font-bold text-background">
                    {em.hotkey}
                  </span>
                </button>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
