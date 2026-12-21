'use client';

// ─── Character rig helpers: articulated arm targets + 8 emotes ───────────────
// Shared by the Bedrock .mcpack rig and its neutral fallback avatar. Every
// value is a target angle; avatars blend toward it inside useFrame only.

export type AvatarPose = 'idle' | 'walking' | 'studying' | 'seated' | 'singing' | 'jump';
export type AvatarEmoteId = 'wave' | 'cheer' | 'bow' | 'write' | 'dance' | 'clap' | 'heart' | 'stretch';
export type CompanionMood = 'idle' | 'thinking' | 'talking' | 'celebrating';

export interface EmoteDef {
  id: AvatarEmoteId;
  hotkey: '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
  label: string;
  /** Short menu label. */
  short: string;
  icon: string;
  durationMs: number;
  looping: boolean;
  accent: 'gold' | 'pink' | 'green' | 'blue';
}

export const EMOTES: EmoteDef[] = [
  { id: 'wave', hotkey: '1', label: 'Friendly Wave', short: 'Wave', icon: '👋', durationMs: 2600, looping: false, accent: 'blue' },
  { id: 'cheer', hotkey: '2', label: 'Victory Cheer', short: 'Cheer', icon: '🏆', durationMs: 2400, looping: false, accent: 'gold' },
  { id: 'bow', hotkey: '3', label: 'Deep Focus Bow', short: 'Bow', icon: '🙇', durationMs: 2600, looping: false, accent: 'green' },
  { id: 'write', hotkey: '4', label: 'Study Grind', short: 'Study', icon: '✍️', durationMs: 3200, looping: false, accent: 'blue' },
  { id: 'dance', hotkey: '5', label: 'Dance Groove', short: 'Dance', icon: '💃', durationMs: 3600, looping: true, accent: 'pink' },
  { id: 'clap', hotkey: '6', label: 'Applause', short: 'Clap', icon: '👏', durationMs: 2800, looping: false, accent: 'gold' },
  { id: 'heart', hotkey: '7', label: 'Heart Hands', short: 'Heart', icon: '💖', durationMs: 3000, looping: false, accent: 'pink' },
  { id: 'stretch', hotkey: '8', label: 'Tired Stretch', short: 'Stretch', icon: '🥱', durationMs: 3200, looping: false, accent: 'green' },
];

export const EMOTE_IDS: AvatarEmoteId[] = EMOTES.map((e) => e.id);

export function emoteById(id: string | null | undefined): EmoteDef | null {
  return EMOTES.find((e) => e.id === id) ?? null;
}

export interface EmoteJoints {
  armLX: number; armRX: number; armLZ: number; armRZ: number;
  elbowL: number; elbowR: number;
  wristLX: number; wristRX: number; wristLZ: number; wristRZ: number;
  fingerL: number; fingerR: number;
  headX: number; headZ: number;
  lean: number; rootY: number; twist: number;
}

const BASE: EmoteJoints = {
  armLX: 0.08, armRX: 0.08, armLZ: 0.1, armRZ: -0.1,
  // Negative elbow X = natural forward bend (flexion).
  elbowL: -0.12, elbowR: -0.12,
  wristLX: 0, wristRX: 0, wristLZ: 0, wristRZ: 0,
  fingerL: 0, fingerR: 0,
  headX: 0, headZ: 0, lean: 0, rootY: 0, twist: 0,
};

export function baseEmoteJoints(): EmoteJoints {
  return { ...BASE };
}

/** 0..1 ramp helper. */
function ramp(ms: number, start: number, end: number): number {
  if (end <= start) return ms >= end ? 1 : 0;
  const t = Math.min(1, Math.max(0, (ms - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

/**
 * Amplitude for avatar arm and emote motion.
 *   • full motion with reduce3d off → 1.
 *   • reduce3d, calm or off (off also covers prefers-reduced-motion through
 *     useEffectiveMotion) → 0: arm sway, swing and emote motion stop.
 */
export function armMotionScale(reduce3d: boolean, motion: 'full' | 'calm' | 'off'): number {
  return !reduce3d && motion === 'full' ? 1 : 0;
}

/**
 * Joint targets for an emote at `elapsedMs` since it started. Returns the
 * blend weight too: in over the first 220ms and out over the last 280ms, so
 * every emote eases in and out of the current pose. Null when finished.
 */
export function emoteAt(
  id: string | null | undefined,
  elapsedMs: number,
): { joints: EmoteJoints; weight: number; def: EmoteDef } | null {
  const def = emoteById(id);
  if (!def || elapsedMs < 0 || elapsedMs > def.durationMs) return null;
  const weight = Math.min(ramp(elapsedMs, 0, 220), 1 - ramp(elapsedMs, def.durationMs - 280, def.durationMs));
  if (weight <= 0.001) return null;
  const s = elapsedMs / 1000;
  const j: EmoteJoints = { ...BASE };
  const wave = Math.sin(s * 7);
  const beat = Math.sin(s * 5);

  switch (def.id) {
    case 'wave': {
      // Raised arm above the head, bent elbow, open hand swinging side to side.
      j.armRX = -2.35;
      j.armRZ = 0.32 + wave * 0.2;
      j.elbowR = -0.62 + Math.sin(s * 7 + 0.4) * 0.12;
      j.wristRX = -0.08;
      j.wristRZ = wave * 0.5;
      j.fingerR = 0.2;
      j.armLX = 0.06;
      j.armLZ = 0.12;
      j.headX = -0.04;
      j.headZ = 0.13;
      j.twist = Math.sin(s * 1.6) * 0.05;
      break;
    }
    case 'cheer': {
      const pump = Math.abs(Math.sin(s * 6));
      j.armLX = -2.8;
      j.armRX = -2.8;
      j.armLZ = -0.42;
      j.armRZ = 0.42;
      j.elbowL = -0.15 - pump * 0.4;
      j.elbowR = -0.15 - pump * 0.4;
      j.wristLX = -0.2;
      j.wristRX = -0.2;
      j.fingerL = 0.9;
      j.fingerR = 0.9;
      j.headX = -0.16;
      j.headZ = Math.sin(s * 6) * 0.05;
      j.rootY = pump * 0.11;
      break;
    }
    case 'bow': {
      const b = ramp(elapsedMs, 0, 650) * (1 - ramp(elapsedMs, 1850, 2600));
      j.lean = 0.52 * b;
      j.headX = 0.32 * b;
      j.armLX = -0.25 * b + 0.08;
      j.armRX = -0.25 * b + 0.08;
      j.armLZ = 0.08;
      j.armRZ = -0.08;
      j.elbowL = -0.14 - 0.35 * b;
      j.elbowR = -0.14 - 0.35 * b;
      j.wristLZ = 0.2 * b;
      j.wristRZ = -0.2 * b;
      j.rootY = -0.05 * b;
      break;
    }
    case 'write': {
      const scribble = Math.sin(s * 11);
      const pageTurn = Math.max(0, Math.sin(s * 2.2)) ** 6;
      // Right hand scribbles in the air at chest height; left hand steadies / turns a page.
      j.armLX = -0.95;
      j.armRX = -0.9;
      j.armLZ = 0.12;
      j.armRZ = -0.16;
      j.elbowL = -1.12 - pageTurn * 0.18;
      j.elbowR = -1.28 + scribble * 0.07;
      j.wristRX = scribble * 0.32;
      j.wristRZ = Math.sin(s * 11 + 0.6) * 0.12;
      j.wristLX = -pageTurn * 0.22;
      j.fingerR = 0.35 + Math.abs(scribble) * 0.4;
      j.fingerL = pageTurn * 0.35;
      j.headX = 0.12 + Math.sin(s * 1.4) * 0.03;
      j.headZ = Math.sin(s * 1.1) * 0.06;
      j.lean = 0.08;
      break;
    }
    case 'dance': {
      j.armLX = -1.65 + beat * 0.85;
      j.armRX = -1.65 - beat * 0.85;
      j.armLZ = -0.48 + beat * 0.15;
      j.armRZ = 0.48 + beat * 0.15;
      j.elbowL = -0.55 - Math.max(0, beat) * 0.25;
      j.elbowR = -0.55 - Math.max(0, -beat) * 0.25;
      j.wristLZ = Math.sin(s * 5 + 1) * 0.35;
      j.wristRZ = -Math.sin(s * 5 + 1) * 0.35;
      j.twist = Math.sin(s * 2.5) * 0.24;
      j.headZ = Math.sin(s * 2.5) * 0.13;
      j.rootY = Math.abs(beat) * 0.085;
      break;
    }
    case 'clap': {
      // Both forearms rise in front of the chest; palms meet on each beat.
      const clap = Math.abs(Math.sin(s * 9));
      const open = 0.26 + (1 - clap) * 0.34;
      j.armLX = -0.95;
      j.armRX = -0.95;
      j.armLZ = open;
      j.armRZ = -open;
      j.elbowL = -1.38;
      j.elbowR = -1.38;
      j.wristLZ = 0.25;
      j.wristRZ = -0.25;
      j.headX = 0.04;
      j.headZ = Math.sin(s * 9) * 0.035;
      j.rootY = clap * 0.018;
      break;
    }
    case 'heart': {
      // Arms arc overhead, hands curving inward like the top of a heart.
      j.armLX = -2.78;
      j.armRX = -2.78;
      j.armLZ = 0.22;
      j.armRZ = -0.22;
      j.elbowL = -0.58;
      j.elbowR = -0.58;
      j.wristLZ = 0.42;
      j.wristRZ = -0.42;
      j.fingerL = 0.25;
      j.fingerR = 0.25;
      j.headX = -0.08;
      j.headZ = Math.sin(s * 2.4) * 0.09;
      j.rootY = Math.sin(s * 2.4) * 0.03;
      j.twist = Math.sin(s * 2.4) * 0.06;
      break;
    }
    case 'stretch': {
      const e = ramp(elapsedMs, 0, 900) * (1 - ramp(elapsedMs, 2100, 3100));
      j.armLX = 0.08 + (-3.0 - 0.08) * e;
      j.armRX = 0.08 + (-3.0 - 0.08) * e;
      j.armLZ = 0.12 + (-0.18 - 0.12) * e;
      j.armRZ = -0.12 + (0.18 + 0.12) * e;
      j.elbowL = -0.12 + (-0.04 + 0.12) * e;
      j.elbowR = -0.12 + (-0.04 + 0.12) * e;
      j.wristLX = -0.2 * e;
      j.wristRX = -0.2 * e;
      j.fingerL = 0.35 * e;
      j.fingerR = 0.35 * e;
      j.headX = -0.24 * e;
      j.lean = -0.06 * e;
      j.rootY = 0.045 * e;
      break;
    }
    default:
      break;
  }
  return { joints: j, weight, def };
}

/**
 * Expressive AI-companion pose at `seconds` on the clock. Shared by both
 * avatar rigs; the avatar blends toward it every frame so the character can
 * think (hand on chin), read/talk (scroll hand + gesturing hand) or celebrate
 * (fist-pump/cheer) without changing the 8-emote wheel.
 */
export function companionAt(mood: CompanionMood, seconds: number): EmoteJoints {
  const s = seconds;
  const j: EmoteJoints = { ...BASE };
  switch (mood) {
    case 'thinking': {
      // Right hand rests on the chin; left arm holds a glowing study scroll.
      j.armLX = -0.82;
      j.armLZ = 0.22;
      j.elbowL = -1.24;
      j.wristLX = -0.18;
      j.wristLZ = 0.2;
      j.armRX = -1.12 + Math.sin(s * 1.2) * 0.025;
      j.armRZ = -0.52;
      j.elbowR = -1.95 + Math.sin(s * 1.2) * 0.03;
      j.wristRX = -0.15;
      j.wristRZ = 0.32;
      j.fingerR = 0.35;
      j.headX = 0.08 + Math.sin(s * 1.4) * 0.025;
      j.headZ = 0.12 + Math.sin(s * 0.9) * 0.025;
      j.twist = 0.04 + Math.sin(s * 0.8) * 0.02;
      j.lean = 0.025;
      j.rootY = 0;
      break;
    }
    case 'talking': {
      // Left hand holds the open scroll; right hand gestures with the beat.
      const beat = Math.sin(s * 2.4);
      j.armLX = -0.86;
      j.armLZ = 0.2;
      j.elbowL = -1.25;
      j.wristLX = -0.2;
      j.wristLZ = 0.18;
      j.fingerL = 0.3;
      j.armRX = -1.08 - Math.abs(Math.sin(s * 2.1)) * 0.42;
      j.armRZ = 0.08 + beat * 0.24;
      j.elbowR = -1.18 + Math.sin(s * 3.2) * 0.3;
      j.wristRX = Math.sin(s * 2.8) * 0.25;
      j.wristRZ = Math.sin(s * 2.8 + 0.5) * 0.18;
      j.fingerR = 0.3;
      j.headX = 0.04 + Math.sin(s * 2.7) * 0.055;
      j.headZ = Math.sin(s * 1.9) * 0.05;
      j.twist = Math.sin(s * 1.3) * 0.055;
      j.lean = 0.01;
      break;
    }
    case 'celebrating': {
      // Energetic fist-pump / cheer.
      const pump = Math.sin(s * 7);
      j.armLX = -2.55 + pump * 0.2;
      j.armRX = -2.55 - pump * 0.2;
      j.armLZ = -0.36;
      j.armRZ = 0.36;
      j.elbowL = -0.34 - Math.max(0, pump) * 0.36;
      j.elbowR = -0.34 - Math.max(0, -pump) * 0.36;
      j.wristLX = -0.18;
      j.wristRX = -0.18;
      j.fingerL = 0.8;
      j.fingerR = 0.8;
      j.headX = -0.12 + Math.abs(pump) * 0.04;
      j.headZ = pump * 0.06;
      j.rootY = Math.abs(Math.sin(s * 7)) * 0.1;
      j.twist = Math.sin(s * 3.5) * 0.08;
      break;
    }
    default: {
      // Friendly open posture, subtle breathing and a gentle look toward the user.
      j.armLX = 0.05;
      j.armRX = 0.05;
      j.armLZ = 0.14;
      j.armRZ = -0.14;
      j.elbowL = -0.18 + Math.sin(s * 1.5) * 0.02;
      j.elbowR = -0.18 + Math.sin(s * 1.5 + 0.6) * 0.02;
      j.headX = 0.03 + Math.sin(s * 1.2) * 0.025;
      j.headZ = Math.sin(s * 0.8) * 0.04;
      break;
    }
  }
  return j;
}
