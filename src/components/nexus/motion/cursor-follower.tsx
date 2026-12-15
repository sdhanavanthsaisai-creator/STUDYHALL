'use client';

import { useEffect, useRef } from 'react';
import { useNexus } from '@/lib/nexus/store';
import type { CursorStyle } from '@/lib/nexus/motion';

/** The styles this component draws itself; every other style is the platform's. */
function isDrawn(cursor: CursorStyle): boolean {
  return cursor === 'large' || cursor === 'dot' || cursor === 'ring';
}

/**
 * Draws the pointer for the styles in `isDrawn`.
 *
 * The system arrow hides only while this component is really drawing: it marks
 * `<html data-cursor-live>` once the listeners are on, and CSS hides the arrow
 * for that mark alone. A blocked script, a browser without `matchMedia` or a
 * coarse pointer therefore keeps the arrow it can see. The shape follows the
 * real pointer with no easing: a cursor that trails the hand reads as lag.
 */
export default function CursorFollower() {
  const cursor = useNexus((s) => s.settings.cursor);
  const shape = useRef<HTMLDivElement | null>(null);

  // Keyed on the style, not on "is a shape showing": switching dot to ring
  // re-runs this, so the live mark can never be lost while the element draws.
  useEffect(() => {
    if (!isDrawn(cursor)) return;
    if (typeof window.matchMedia !== 'function' || !window.matchMedia('(pointer: fine)').matches) return;
    const el = shape.current;
    if (!el) return;

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      // One write per move on one element, in the same frame as the real
      // pointer. The stylesheet decides where the shape sits on that point:
      // the dot and the ring sit on its middle, the arrow on its tip.
      el.style.setProperty('--nxs-cursor-x', `${event.clientX}px`);
      el.style.setProperty('--nxs-cursor-y', `${event.clientY}px`);
      el.dataset.on = '1';
    };
    const onDown = () => { el.dataset.down = '1'; };
    const onUp = () => { delete el.dataset.down; };
    const onLeave = () => { delete el.dataset.on; };

    // Live marker for the stylesheet: the arrow may hide only from here on.
    document.documentElement.dataset.cursorLive = '1';

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('blur', onLeave);
    document.addEventListener('pointerleave', onLeave);

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('blur', onLeave);
      document.removeEventListener('pointerleave', onLeave);
      delete document.documentElement.dataset.cursorLive;
    };
  }, [cursor]);

  if (!isDrawn(cursor)) return null;
  return <div ref={shape} className="nxs-cursor" aria-hidden="true" />;
}
