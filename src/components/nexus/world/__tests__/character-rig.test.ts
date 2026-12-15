import { describe, expect, test } from 'bun:test';
import { armMotionScale, EMOTES, emoteAt, emoteById } from '../CharacterRig';

describe('emote rig library', () => {
  test('defines 8 emotes with hotkeys 1–8', () => {
    expect(EMOTES).toHaveLength(8);
    expect(EMOTES.map((e) => e.hotkey)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(new Set(EMOTES.map((e) => e.id)).size).toBe(8);
    EMOTES.forEach((e) => expect(e.durationMs).toBeGreaterThan(1000));
  });

  test('unknown ids never play', () => {
    expect(emoteById('nope')).toBeNull();
    expect(emoteAt('nope', 500)).toBeNull();
    expect(emoteAt(null, 500)).toBeNull();
  });

  test('every emote eases in, stays finite, and ends cleanly', () => {
    for (const def of EMOTES) {
      expect(emoteAt(def.id, def.durationMs + 1)).toBeNull();
      const mid = emoteAt(def.id, Math.round(def.durationMs * 0.5));
      expect(mid).not.toBeNull();
      expect(mid!.weight).toBeGreaterThan(0.95);
      for (const v of Object.values(mid!.joints)) expect(Number.isFinite(v)).toBe(true);
      const early = emoteAt(def.id, 1);
      if (early) expect(early.weight).toBeLessThan(0.1);
    }
  });

  test('arm and emote amplitude respects reduce3d and reduced motion', () => {
    // Full motion.
    expect(armMotionScale(false, 'full')).toBe(1);
    // reduce3d or prefers-reduced-motion (mapped to 'off') stops the motion.
    expect(armMotionScale(true, 'full')).toBe(0);
    expect(armMotionScale(true, 'calm')).toBe(0);
    expect(armMotionScale(false, 'off')).toBe(0);
    // The app's calm level lowers it instead of stopping it.
    expect(armMotionScale(false, 'calm')).toBeGreaterThan(0);
    expect(armMotionScale(false, 'calm')).toBeLessThan(1);
  });

  test('pose actually moves frames (no frozen emote)', () => {
    for (const def of EMOTES) {
      // Sample during the entry ramp vs the hold so held poses (bow, stretch) differ.
      const a = emoteAt(def.id, def.durationMs * 0.12);
      const b = emoteAt(def.id, def.durationMs * 0.55);
      expect(a).not.toBeNull();
      expect(b).not.toBeNull();
      const keys = Object.keys(a!.joints) as Array<keyof typeof a.joints>;
      const changed = keys.some((k) => Math.abs(a!.joints[k] - b!.joints[k]) > 1e-4);
      expect(changed).toBe(true);
    }
  });
});
