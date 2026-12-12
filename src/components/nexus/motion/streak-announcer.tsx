'use client';

import { useEffect, useRef } from 'react';
import { getStreakTickSnapshot, subscribeStreakTick } from '@/lib/nexus/streak-bus';

/**
 * Screen-reader announcement for the daily streak tick.
 *
 * The pill shows the change on screen and the tone is off by default, so this
 * polite live region says the same thing in words. It runs at every motion
 * setting: the words are information, not decoration. The text is written once
 * per tick and kept, so a reader can finish it after the loud part is gone.
 */
export default function StreakAnnouncer() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const say = () => {
      const tick = getStreakTickSnapshot();
      // The bus clears the event to null at the end of the window; keep the words.
      if (!tick || !ref.current) return;
      const days = `${tick.count} ${tick.count === 1 ? 'day' : 'days'}`;
      ref.current.textContent =
        tick.milestone != null
          ? `Study streak: ${days} — a milestone. You reached today's 30-minute goal.`
          : `Study streak: ${days}. You reached today's 30-minute goal.`;
    };
    // A tick can land between render and this effect; say it then.
    say();
    return subscribeStreakTick(say);
  }, []);

  return <div ref={ref} role="status" aria-live="polite" aria-atomic="true" className="sr-only" />;
}
