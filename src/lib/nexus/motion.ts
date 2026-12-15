/**
 * Press effects — the catalogue every button draws from.
 *
 * Each button gets one signature, chosen from its label + role, so "Save
 * changes" always squishes and "Continue" always sweeps. The allocator avoids
 * handing the same effect to two different labels on a screen, which is what
 * makes a page of buttons feel individually alive without becoming noise.
 */
export type PressPreset =
  | 'dip'
  | 'squish'
  | 'bounce'
  | 'ripple'
  | 'ink'
  | 'bloom'
  | 'border'
  | 'underline'
  | 'sheen'
  | 'burst'
  | 'spin'
  | 'flip'
  | 'blink'
  | 'nudge'
  | 'key'
  | 'depth'
  | 'elastic'
  | 'blob'
  | 'flash'
  | 'sharpen'
  | 'tick';

export interface PressPresetDef {
  id: PressPreset;
  label: string;
  note: string;
}

export const PRESS_PRESETS: PressPresetDef[] = [
  { id: 'dip', label: 'Dip', note: 'Scale down and settle back.' },
  { id: 'squish', label: 'Squish', note: 'Wider and shorter, like a cushion.' },
  { id: 'bounce', label: 'Bounce', note: 'Compress, overshoot, rest.' },
  { id: 'ripple', label: 'Ripple', note: 'Ring from the exact tap point.' },
  { id: 'ink', label: 'Ink drop', note: 'A drop blooms under the finger.' },
  { id: 'bloom', label: 'Glow bloom', note: 'Halo blooms from the pointer.' },
  { id: 'border', label: 'Border draw', note: 'The outline tightens around the press.' },
  { id: 'underline', label: 'Underline sweep', note: 'A rule runs left to right.' },
  { id: 'sheen', label: 'Sheen', note: 'A light band sweeps across.' },
  { id: 'burst', label: 'Micro-burst', note: 'A dotted ring escapes outward.' },
  { id: 'spin', label: 'Icon spin', note: 'The glyph turns; the label stays put.' },
  { id: 'flip', label: 'Flip', note: 'Tips back on its X axis.' },
  { id: 'blink', label: 'Blink', note: 'The focus ring flickers once.' },
  { id: 'nudge', label: 'Nudge', note: 'Shifts a couple of pixels.' },
  { id: 'key', label: 'Key press', note: 'Travels down; the shadow closes.' },
  { id: 'depth', label: 'Depth push', note: 'Pushes into the surface.' },
  { id: 'elastic', label: 'Elastic', note: 'Stretches wide, then snaps.' },
  { id: 'blob', label: 'Liquid blob', note: 'Corners morph while pressed.' },
  { id: 'flash', label: 'Invert flash', note: 'One inverted frame.' },
  { id: 'sharpen', label: 'Sharpen', note: 'Blurs for a beat, then crisps.' },
  { id: 'tick', label: 'Tick', note: 'Almost still — the click is the feedback.' },
];

/**
 * `auto` lets every label pick its own effect. Any preset pins that one effect
 * to every button in the app — the choice from the press gallery.
 */
export type PressStyle = PressPreset | 'auto';

export const PRESS_STYLES: readonly PressStyle[] = ['auto', ...PRESS_PRESETS.map((p) => p.id)];

export type PressIntent = 'commit' | 'cancel' | 'destructive' | 'navigate' | 'toggle' | 'run';

/** Which effects suit which intent. Order matters: the first unused one wins. */
const INTENT_POOL: Record<PressIntent, PressPreset[]> = {
  commit: ['squish', 'bounce', 'key', 'depth'],
  cancel: ['nudge', 'dip', 'flip'],
  destructive: ['border', 'burst', 'blink', 'flash'],
  navigate: ['underline', 'sheen', 'ripple', 'nudge'],
  toggle: ['dip', 'blob', 'elastic', 'tick'],
  run: ['bloom', 'ink', 'spin', 'sharpen'],
};

const DESTRUCTIVE = /delete|remove|clear|reset|discard|trash|sign out|log out|unsubscribe/i;
const CANCEL = /cancel|close|dismiss|back|not now|later|skip/i;
const NAVIGATE = /next|continue|open|view|go to|back to|more|see all|previous/i;
const TOGGLE = /toggle|switch|theme|mood|mode|on$|off$/i;

export function intentFor(label: string): PressIntent {
  if (DESTRUCTIVE.test(label)) return 'destructive';
  if (CANCEL.test(label)) return 'cancel';
  if (NAVIGATE.test(label)) return 'navigate';
  if (TOGGLE.test(label)) return 'toggle';
  if (/^(save|add|create|confirm|done|complete|update|apply|ok)$/i.test(label.trim())) return 'commit';
  return 'run';
}

function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const assigned = new Map<string, PressPreset>();
const claimed = new Set<PressPreset>();

/** Deterministic per-label effect, skipping effects another label already owns. */
export function presetFor(label: string, intent: PressIntent = intentFor(label)): PressPreset {
  const key = `${intent}:${label.toLowerCase()}`;
  const cached = assigned.get(key);
  if (cached) return cached;

  // Prefer an unused effect that suits the intent; once that short list is
  // spent, borrow from the whole catalogue so labels keep differing.
  const pool = [...INTENT_POOL[intent], ...PRESS_PRESETS.map((p) => p.id)];
  const start = hash(key) % pool.length;
  for (let i = 0; i < pool.length; i += 1) {
    const candidate = pool[(start + i) % pool.length];
    if (!claimed.has(candidate)) {
      claimed.add(candidate);
      assigned.set(key, candidate);
      return candidate;
    }
  }
  const fallback = INTENT_POOL[intent][start % INTENT_POOL[intent].length];
  assigned.set(key, fallback);
  return fallback;
}

export const MOTION_LEVELS = ['full', 'calm', 'off'] as const;
export type MotionLevel = (typeof MOTION_LEVELS)[number];

export const DENSITIES = ['compact', 'comfy', 'spacious'] as const;
export type Density = (typeof DENSITIES)[number];

export const RADIUS_SCALES = ['sharp', 'soft', 'round'] as const;
export type RadiusScale = (typeof RADIUS_SCALES)[number];

export const GLASS_LEVELS = ['off', 'low', 'full'] as const;
export type GlassLevel = (typeof GLASS_LEVELS)[number];

/**
 * Pointer shapes. `system` keeps the arrow the operating system draws; `large`
 * draws a bigger arrow for eyes that lose the small one; the rest are a CSS
 * keyword or an app-drawn follower.
 */
export const CURSOR_STYLES = ['system', 'large', 'crosshair', 'cell', 'dot', 'ring'] as const;
export type CursorStyle = (typeof CURSOR_STYLES)[number];

/** The "Feel" levers, and the value each one takes when nothing is stored. */
export interface FeelSettings {
  density: Density;
  radius: RadiusScale;
  glass: GlassLevel;
  motion: MotionLevel;
  /** Pointer shape for the whole app. */
  cursor: CursorStyle;
  /** The press effect used by every button; `auto` gives each label its own. */
  press: PressStyle;
  pressSounds: boolean;
  haptics: boolean;
}

export const FEEL_DEFAULTS: FeelSettings = {
  density: 'comfy',
  radius: 'soft',
  glass: 'full',
  motion: 'full',
  cursor: 'system',
  press: 'auto',
  pressSounds: false,
  haptics: true,
};

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

/**
 * Fill every feel setting with its default when it is missing or not a known
 * value. Saved workspaces from before these levers existed have none of these
 * fields, and `undefined` in `data-density` or `data-motion` would silently skip
 * the compact/sharp/calm rules instead of applying the default.
 */
export function withFeelDefaults<T extends Partial<FeelSettings>>(settings: T): T & FeelSettings {
  return {
    ...settings,
    density: oneOf(settings.density, DENSITIES) ?? FEEL_DEFAULTS.density,
    radius: oneOf(settings.radius, RADIUS_SCALES) ?? FEEL_DEFAULTS.radius,
    glass: oneOf(settings.glass, GLASS_LEVELS) ?? FEEL_DEFAULTS.glass,
    motion: oneOf(settings.motion, MOTION_LEVELS) ?? FEEL_DEFAULTS.motion,
    cursor: oneOf(settings.cursor, CURSOR_STYLES) ?? FEEL_DEFAULTS.cursor,
    press: oneOf(settings.press, PRESS_STYLES) ?? FEEL_DEFAULTS.press,
    pressSounds: typeof settings.pressSounds === 'boolean' ? settings.pressSounds : FEEL_DEFAULTS.pressSounds,
    haptics: typeof settings.haptics === 'boolean' ? settings.haptics : FEEL_DEFAULTS.haptics,
  };
}
