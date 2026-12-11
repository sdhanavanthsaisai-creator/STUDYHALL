'use client';

import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';

/**
 * Card entrance. Full: a short rise and settle. Calm: a fade. Off: nothing.
 *
 * Only the first eight items get an animation; later ones appear at once, so a
 * long page never starts dozens of springs on one frame.
 */
export function Reveal({
  index = 0,
  children,
  className,
}: {
  index?: number;
  children: ReactNode;
  className?: string;
}) {
  const mode = useEffectiveMotion();
  const delay = Math.min(index, 7) * 0.04;

  if (mode === 'off') return <div className={className}>{children}</div>;
  if (mode === 'calm') {
    return (
      <motion.div
        className={className}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2, delay, ease: 'easeOut' }}
      >
        {children}
      </motion.div>
    );
  }
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 10, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 300, damping: 28, delay }}
    >
      {children}
    </motion.div>
  );
}
