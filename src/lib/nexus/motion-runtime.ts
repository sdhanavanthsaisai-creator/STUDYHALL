'use client';

/**
 * The motion runtime — one answer to "may I animate?".
 *
 * Components ask this instead of reading the setting themselves, so the system
 * preference cannot be forgotten in one place. `prefers-reduced-motion` wins
 * over the app setting: a user who told their OS to reduce motion gets the same
 * tree as the app's `off` level.
 */
import { useEffect, useState } from 'react';
import { useNexus } from './store';
import type { MotionLevel } from './motion';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

export function useSystemReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(REDUCED_QUERY);
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return reduced;
}

/** The level every animation must obey: app setting, capped by the OS. */
export function useEffectiveMotion(): MotionLevel {
  const setting = useNexus((s) => s.settings.motion);
  const reduced = useSystemReducedMotion();
  return reduced ? 'off' : setting;
}

/** True only while the tab is visible; decorative loops stop when it is not. */
export function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  return visible;
}
