'use client';

/**
 * A clock or calendar mark that flips on its own axis.
 *
 * Hover starts the flip through CSS. A tap has no hover on a phone, so a
 * pointer-down sets `data-flip` for one flip. The wrapper keeps the icon's
 * size, and the movement is pure `transform`, so no neighbour moves.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';

const FLIP_MS = 440;

export default function FlipIcon({ children }: { children: ReactNode }) {
  const mode = useEffectiveMotion();
  const [on, setOn] = useState(false);

  // One flip per tap: the mark turns back with the CSS transition, so the flag
  // only has to stay on for the length of that transition.
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setOn(false), FLIP_MS);
    return () => clearTimeout(timer);
  }, [on]);

  return (
    <span className="nxs-flip" data-flip={on ? 'on' : undefined} onPointerDown={() => {
      if (mode === 'full') setOn(true);
    }}>
      <span className="nxs-flip-face" aria-hidden="true">{children}</span>
    </span>
  );
}
