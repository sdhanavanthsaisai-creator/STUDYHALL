'use client';

import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * A number that rolls its digits instead of swapping the text.
 *
 * full: each digit is a 1em window over a 0–9 column, moved with `transform`.
 * calm: the whole value fades once.
 * off:  plain text.
 * Width never animates — a carry only adds a column.
 */
export function RollingNumber({
  value,
  className,
  suffix,
  label,
}: {
  value: number;
  className?: string;
  suffix?: string;
  label?: string;
}) {
  const mode = useEffectiveMotion();
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  const text = String(safe);
  const readout = label ?? `${text}${suffix ?? ''}`;

  if (mode !== 'full') {
    return (
      <span className={cn('tabular-nums', className)} aria-label={readout}>
        {mode === 'calm' ? (
          <motion.span
            key={text}
            initial={{ opacity: 0.35 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="inline-block"
            aria-hidden="true"
          >
            {text}
          </motion.span>
        ) : (
          <span aria-hidden="true">{text}</span>
        )}
        {suffix && <span aria-hidden="true">{suffix}</span>}
      </span>
    );
  }

  return (
    <span className={cn('inline-flex tabular-nums', className)} aria-label={readout}>
      {text.split('').map((char, index) => {
        // Key by place from the right, so a tens column survives 9 → 10.
        const place = text.length - index;
        if (!/\d/.test(char)) {
          return (
            <span key={`sep-${place}`} aria-hidden="true" className="inline-block">
              {char}
            </span>
          );
        }
        return (
          <span
            key={place}
            aria-hidden="true"
            className="relative inline-block h-[1em] overflow-hidden align-baseline"
          >
            <motion.span
              className="flex flex-col"
              animate={{ y: `${-Number(char)}em` }}
              transition={{ type: 'spring', stiffness: 320, damping: 30, mass: 0.6 }}
            >
              {DIGITS.map((digit) => (
                <span key={digit} className="block h-[1em] text-center leading-[1em]">
                  {digit}
                </span>
              ))}
            </motion.span>
          </span>
        );
      })}
      {suffix && <span aria-hidden="true">{suffix}</span>}
    </span>
  );
}
