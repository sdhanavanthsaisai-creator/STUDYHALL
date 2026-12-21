'use client';

// ─── Mobile landscape immersion ───────────────────────────────────────────────
// Landscape-first helpers for the 3D Sanctuary:
//   • requestLandscapeImmersive() must be called inside a user gesture (the tap
//     on Enter Game Mode). It asks for fullscreen and locks orientation to
//     landscape where the browser allows it.
//   • releaseLandscapeImmersive() unlocks orientation and exits fullscreen when
//     the player returns to App Mode.
//   • useMobileLandscape() tracks touch + portrait so GameMode can show the
//     "Rotate Your Phone" guard on iOS Safari and other browsers that ignore
//     the orientation lock, and dismiss it automatically on rotate.
//   • useScreenWakeLock() keeps the screen awake while a focus timer runs.

import { useCallback, useEffect, useState } from 'react';

interface OrientationLike {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
  type?: string;
}

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

/** True on phones, tablets and touch laptops. */
export function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const noHover = window.matchMedia?.('(hover: none)').matches ?? false;
    return coarse || noHover || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
  } catch {
    return false;
  }
}

/** Track whether this device is touch-first (client-only, updates on change). */
export function useIsTouchDevice(): boolean {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const update = () => setTouch(isTouchDevice());
    update();
    const queries: MediaQueryList[] = [];
    try {
      for (const q of ['(pointer: coarse)', '(hover: none)']) {
        const mq = window.matchMedia?.(q);
        if (mq) {
          mq.addEventListener?.('change', update);
          queries.push(mq);
        }
      }
    } catch { /* matchMedia unavailable */ }
    window.addEventListener('resize', update);
    return () => {
      queries.forEach((mq) => mq.removeEventListener?.('change', update));
      window.removeEventListener('resize', update);
    };
  }, []);
  return touch;
}

function isPortraitViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth;
}

/**
 * Ask the browser for fullscreen + landscape orientation. Call this directly
 * inside a click/tap handler so the user gesture is still active. Every step is
 * best-effort: unsupported browsers simply fall back to the portrait guard.
 */
export function requestLandscapeImmersive(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (!isTouchDevice()) return;

  try {
    const doc = document as FullscreenDocument;
    const activeFullscreen = document.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
    if (!activeFullscreen) {
      const root = document.documentElement as FullscreenElement;
      const request = root.requestFullscreen?.() ?? root.webkitRequestFullscreen?.();
      if (request && typeof (request as Promise<void>).catch === 'function') {
        void (request as Promise<void>).catch(() => { /* fullscreen denied or unsupported */ });
      }
    }
  } catch { /* fullscreen unavailable */ }

  try {
    const orientation = (screen as Screen & { orientation?: OrientationLike }).orientation;
    const locked = orientation?.lock?.('landscape');
    if (locked && typeof locked.catch === 'function') {
      void locked.catch(() => { /* orientation lock denied — portrait guard takes over */ });
    }
  } catch { /* orientation lock unavailable */ }
}

/** Unlock orientation and leave fullscreen when switching back to App Mode. */
export function releaseLandscapeImmersive(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  try {
    const orientation = (screen as Screen & { orientation?: OrientationLike }).orientation;
    orientation?.unlock?.();
  } catch { /* orientation unlock unavailable */ }
  try {
    const doc = document as FullscreenDocument;
    const activeFullscreen = document.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
    if (activeFullscreen) {
      const exit = document.exitFullscreen?.() ?? doc.webkitExitFullscreen?.();
      if (exit && typeof (exit as Promise<void>).catch === 'function') {
        void (exit as Promise<void>).catch(() => { /* already left fullscreen */ });
      }
    }
  } catch { /* exitFullscreen unavailable */ }
}

/**
 * Tap handler helper: request landscape/fullscreen in the same user gesture,
 * then switch the workspace to Game Mode.
 */
/**
 * Mark the current URL as an explicit Game Mode entry (`?mode=game`) unless it
 * already points at `/world`. Startup reads this marker, so a normal open of
 * the app never resumes Game Mode from saved state alone.
 */
export function markGameModeUrl(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const onWorld = url.pathname === '/world' || url.pathname.startsWith('/world/');
  if (!onWorld && url.searchParams.get('mode') !== 'game') {
    url.searchParams.set('mode', 'game');
    window.history.replaceState(window.history.state, '', url);
  }
}

/**
 * Tap handler helper: mark the URL, request landscape/fullscreen in the same
 * user gesture, then switch the workspace to Game Mode.
 */
export function enterGameModeWithLandscape(
  setSetting: (patch: { workspaceMode: 'game' | 'app' }) => void,
): void {
  markGameModeUrl();
  requestLandscapeImmersive();
  setSetting({ workspaceMode: 'game' });
}

export interface MobileLandscapeState {
  /** Touch-first device (phone / tablet). */
  isTouch: boolean;
  /** Current viewport is portrait (height > width). */
  isPortrait: boolean;
  /** True when the Rotate Your Phone guard should cover the game. */
  showRotateGuard: boolean;
  /** Dismiss the guard and allow portrait play for this session. */
  continueInPortrait: () => void;
}

/**
 * Mount inside GameMode. Releases fullscreen / orientation lock when Game Mode
 * unmounts (App Mode switch). Shows the portrait guard on touch devices in
 * portrait until the device rotates to landscape or the user taps Continue.
 */
export function useMobileLandscape(enabled = true): MobileLandscapeState {
  const isTouch = useIsTouchDevice();
  const [isPortrait, setIsPortrait] = useState<boolean>(() => isPortraitViewport());
  const [bypassed, setBypassed] = useState(false);

  useEffect(() => {
    const update = () => {
      const portrait = isPortraitViewport();
      setIsPortrait(portrait);
      // Rotating to landscape clears any earlier "Continue in Portrait" bypass
      // so the next portrait entry shows the guard again.
      if (!portrait) setBypassed(false);
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    let mq: MediaQueryList | null = null;
    try {
      mq = window.matchMedia?.('(orientation: portrait)') ?? null;
      mq?.addEventListener?.('change', update);
    } catch { /* matchMedia unavailable */ }
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
      mq?.removeEventListener?.('change', update);
    };
  }, []);

  // Leaving Game Mode (or unmounting) always unlocks orientation and exits
  // fullscreen; only GameMode itself uses this hook.
  useEffect(() => {
    if (!enabled) return;
    return () => releaseLandscapeImmersive();
  }, [enabled]);

  const continueInPortrait = useCallback(() => setBypassed(true), []);

  return {
    isTouch,
    isPortrait,
    showRotateGuard: enabled && isTouch && isPortrait && !bypassed,
    continueInPortrait,
  };
}

/**
 * Hold a screen wake lock while `active` is true (a running, unpaused focus
 * timer). Releases on pause, completion or unmount and re-acquires when the
 * tab becomes visible again. Gracefully does nothing when unsupported.
 */
export function useScreenWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined' || typeof navigator === 'undefined') return;
    const nav = navigator as unknown as { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } };
    const wakeLock = nav.wakeLock;
    if (!wakeLock || typeof wakeLock.request !== 'function') return;

    let cancelled = false;
    let sentinel: WakeLockSentinelLike | null = null;

    const acquire = () => {
      if (cancelled || sentinel || document.visibilityState === 'hidden') return;
      let request: Promise<WakeLockSentinelLike>;
      try {
        request = wakeLock.request('screen');
      } catch {
        return;
      }
      void request
        .then((lock) => {
          if (cancelled) {
            void lock.release().catch(() => { /* already released */ });
            return;
          }
          sentinel = lock;
        })
        .catch(() => { /* wake lock unavailable or denied */ });
    };

    const release = () => {
      const held = sentinel;
      sentinel = null;
      if (held && !held.released) void held.release().catch(() => { /* already released */ });
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire();
      else release();
    };

    acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      release();
    };
  }, [active]);
}
