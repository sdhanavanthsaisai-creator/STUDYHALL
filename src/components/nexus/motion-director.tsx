'use client';

import { useEffect } from 'react';
import { useNexus } from '@/lib/nexus/store';
import { intentFor, presetFor } from '@/lib/nexus/motion';
import { clickTone, hapticPulse, primeAudio } from '@/lib/nexus/feedback';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';

/**
 * One place that gives every button its own press animation.
 *
 * Buttons opt out with `data-press-lock="off"` (used by the gallery, which sets
 * its own presets). The observer only stamps elements that have no signature
 * yet, so a re-render never re-randomises what the user just learned.
 *
 * A pinned press style from the gallery or Settings (`settings.press`) replaces
 * the per-label pick on every button. The per-label pick is kept in
 * `data-press-auto`, so switching back to `auto` restores the exact same
 * effects without re-rolling them. Pinned buttons also carry `data-press-pin`,
 * which lets a theme's own press step aside (see Comic Hero in appearance.css).
 */
export default function MotionDirector() {
  // Effective, not raw: the OS reduced-motion preference caps the app setting.
  const motion = useEffectiveMotion();
  const press = useNexus((s) => s.settings.press);
  const pressSounds = useNexus((s) => s.settings.pressSounds);
  const haptics = useNexus((s) => s.settings.haptics);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.motion = motion;
    return () => {
      delete root.dataset.motion;
    };
  }, [motion]);

  useEffect(() => {
    if (motion === 'off') return;

    let frame = 0;

    const labelOf = (el: HTMLElement) => {
      const text = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
      return text.slice(0, 64);
    };

    const pinned = press && press !== 'auto' ? press : null;

    const stamp = () => {
      frame = 0;
      // Every button, not only the unstamped ones: a pinned style has to reach
      // buttons that already carry a signature from `auto`.
      const nodes = document.querySelectorAll<HTMLElement>('button, [role="button"]');
      nodes.forEach((el) => {
        if (el.dataset.pressLock === 'off') return;
        const label = labelOf(el) || el.dataset.slot || 'button';
        const intent = intentFor(label);
        el.dataset.pressAuto ??= presetFor(label, intent);
        const next = pinned ?? el.dataset.pressAuto;
        if (el.dataset.press !== next) el.dataset.press = next;
        if (pinned) {
          if (el.dataset.pressPin !== '1') el.dataset.pressPin = '1';
        } else if (el.dataset.pressPin) {
          delete el.dataset.pressPin;
        }
        if (el.dataset.pressIntent !== intent) el.dataset.pressIntent = intent;
      });
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(stamp);
    };

    stamp();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });

    const onDown = (event: PointerEvent) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-press]');
      if (!target) return;

      const rect = target.getBoundingClientRect();
      target.style.setProperty('--press-x', `${event.clientX - rect.left}px`);
      target.style.setProperty('--press-y', `${event.clientY - rect.top}px`);

      const intent = target.dataset.pressIntent;
      if (pressSounds) {
        primeAudio();
        clickTone(intent === 'destructive' ? 'error' : target.dataset.press === 'tick' ? 'glass' : 'wood');
      }
      if (haptics) {
        // Each intent gets its own beat, so the hand can tell a save from a
        // delete without looking at the screen.
        hapticPulse(
          intent === 'destructive' ? 'error'
            : intent === 'commit' ? 'medium'
              : intent === 'toggle' ? 'toggle'
                : intent === 'navigate' || intent === 'cancel' ? 'tap'
                  : 'light',
        );
      }
    };

    window.addEventListener('pointerdown', onDown, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('pointerdown', onDown);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [motion, press, pressSounds, haptics]);

  return null;
}
