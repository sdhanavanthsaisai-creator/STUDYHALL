/**
 * Interface feedback: short synthesized ticks (no audio files) and haptics.
 *
 * The context is created on the first gesture that needs it, which is also the
 * gesture that grants playback permission, so nothing is queued or lost.
 */
export type FeedbackTone = 'wood' | 'glass' | 'pulse' | 'error' | 'success';

let ctx: AudioContext | null = null;

type AudioCtor = typeof AudioContext;

function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (ctx) return ctx;
  const Ctor: AudioCtor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    ctx = null;
  }
  return ctx;
}

export function primeAudio(): void {
  const ac = audioContext();
  if (ac && ac.state === 'suspended') void ac.resume();
}

const TONES: Record<FeedbackTone, { freq: number; type: OscillatorType; decay: number; gain: number; slide?: number }> = {
  wood: { freq: 420, type: 'triangle', decay: 0.055, gain: 0.05, slide: 220 },
  glass: { freq: 1180, type: 'sine', decay: 0.09, gain: 0.035 },
  pulse: { freq: 180, type: 'sine', decay: 0.07, gain: 0.05 },
  error: { freq: 150, type: 'square', decay: 0.09, gain: 0.035, slide: 90 },
  success: { freq: 720, type: 'sine', decay: 0.14, gain: 0.045, slide: 980 },
};

/** One short note. Safe to call before a user gesture — it simply stays silent. */
export function clickTone(tone: FeedbackTone = 'wood'): void {
  const ac = audioContext();
  if (!ac || ac.state !== 'running') return;
  const spec = TONES[tone];
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = spec.type;
  osc.frequency.setValueAtTime(spec.freq, now);
  if (spec.slide) osc.frequency.exponentialRampToValueAtTime(spec.slide, now + spec.decay);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(spec.gain, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + spec.decay);
  osc.connect(gain).connect(ac.destination);
  osc.start(now);
  osc.stop(now + spec.decay + 0.02);
}

/**
 * Haptic vocabulary. Short single beats for presses, two-beat patterns for
 * answers, and two longer signatures for the streak.
 *
 * A phone motor reads a number as one buzz in milliseconds, and an array as
 * buzz · pause · buzz. Keep every beat under 30 ms: longer reads as a rattle,
 * not as a tap.
 */
export type HapticWeight =
  | 'tap' | 'light' | 'medium' | 'heavy'
  | 'toggle' | 'success' | 'error' | 'celebrate' | 'milestone';

const PATTERNS: Record<HapticWeight, number | number[]> = {
  tap: 5,
  light: 9,
  medium: 15,
  heavy: 26,
  toggle: [7, 22, 7],
  success: [9, 26, 13],
  error: [16, 34, 16],
  // The daily streak: a soft beat, a lift, then a settle.
  celebrate: [10, 42, 14, 48, 24],
  // A milestone day: the same shape, one beat longer.
  milestone: [12, 30, 12, 30, 12, 64, 34],
};

let lastWeight: HapticWeight | null = null;
let lastAt = 0;

/**
 * One pulse. Silent on devices without a vibration motor (iOS Safari, desktop),
 * in a hidden tab, and when the same pulse repeats inside 45 ms — a chip inside
 * a card must not buzz twice for one press.
 */
export function hapticPulse(weight: HapticWeight = 'light'): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  if (typeof document !== 'undefined' && document.hidden) return;

  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (weight === lastWeight && now - lastAt < 45) return;
  lastWeight = weight;
  lastAt = now;

  try {
    navigator.vibrate(PATTERNS[weight]);
  } catch {
    /* no haptics available */
  }
}
