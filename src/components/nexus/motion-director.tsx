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
 */
export default function MotionDirector() {
  // Effective, not raw: the OS reduced-motion preference caps the app setting.
  const motion = useEffectiveMotion();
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

    const stamp = () => {
      frame = 0;
      const nodes = document.querySelectorAll<HTMLElement>('button:not([data-press]), [role="button"]:not([data-press])');
      nodes.forEach((el) => {
        if (el.dataset.pressLock === 'off') return;
        const label = labelOf(el) || el.dataset.slot || 'button';
        const intent = intentFor(label);
        el.dataset.press = presetFor(label, intent);
        el.dataset.pressIntent = intent;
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
  }, [motion, pressSounds, haptics]);

  return null;
}
