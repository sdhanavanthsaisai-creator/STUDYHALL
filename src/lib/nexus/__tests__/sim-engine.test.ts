import { describe, expect, test } from 'bun:test';
import { buildSeed } from '@/lib/nexus/seed';
import {
  deriveSimState, levelForXp, phaseForHour, seasonForMonth,
} from '@/lib/nexus/sim-engine';
import { BUILDINGS } from '@/components/nexus/world/world-layout';
import { validateDecoration } from '@/lib/nexus/sanctuary-expansion';

const seed = buildSeed();
const fixedNow = new Date('2026-04-15T09:30:00');

describe('sim engine', () => {
  test('is deterministic for the same data and clock', () => {
    const a = deriveSimState(seed, { now: fixedNow });
    const b = deriveSimState(seed, { now: fixedNow });
    expect(a).toEqual(b);
  });

  test('meters stay inside 0–100', () => {
    const sim = deriveSimState(seed, { now: fixedNow });
    expect(sim.needs.focusEnergy).toBeGreaterThanOrEqual(0);
    expect(sim.needs.focusEnergy).toBeLessThanOrEqual(100);
    expect(sim.needs.harmony).toBeGreaterThanOrEqual(0);
    expect(sim.needs.harmony).toBeLessThanOrEqual(100);
  });

  test('clock and season follow the local date', () => {
    expect(phaseForHour(5)).toBe('morning');
    expect(phaseForHour(11)).toBe('morning');
    expect(phaseForHour(12)).toBe('afternoon');
    expect(phaseForHour(17)).toBe('evening');
    expect(phaseForHour(21)).toBe('night');
    expect(seasonForMonth(2)).toBe('spring');
    expect(seasonForMonth(5)).toBe('summer');
    expect(seasonForMonth(8)).toBe('autumn');
    expect(seasonForMonth(11)).toBe('winter');
    const sim = deriveSimState(seed, { now: fixedNow });
    expect(sim.clock.phase).toBe('morning');
    expect(sim.clock.season).toBe('spring');
    expect(sim.clock.clockLabel).toBe('09:30');
  });

  test('XP levels rise on fixed thresholds', () => {
    expect(levelForXp(0).level).toBe(1);
    expect(levelForXp(119).level).toBe(1);
    expect(levelForXp(120).level).toBe(2);
    expect(levelForXp(480).level).toBe(3);
  });

  test('timber is earned from study and reduced only by spending', () => {
    const base = deriveSimState(seed, { now: fixedNow });
    expect(base.timberEarned).toBeGreaterThanOrEqual(0);
    expect(base.timber).toBe(base.timberEarned);
    const spent = deriveSimState(seed, { now: fixedNow, timberSpent: 3 });
    expect(spent.timber).toBe(Math.max(0, base.timberEarned - 3));
  });

  test('activity follows the pomodoro and build state', () => {
    expect(deriveSimState(seed, { now: fixedNow, pomoPhase: 'focus' }).activity).toBe('studying');
    expect(deriveSimState(seed, { now: fixedNow, pomoPhase: 'break' }).activity).toBe('resting');
    expect(deriveSimState(seed, { now: fixedNow, buildMode: true }).activity).toBe('building');
    expect(deriveSimState(seed, { now: fixedNow }).activity).toBe('idle');
  });

  test('the next plot shows its exact requirement', () => {
    const sim = deriveSimState(seed, { now: fixedNow, unlockedTerraces: ['courtyard'] });
    expect(sim.nextUnlock?.id).toBe('east');
    expect(sim.nextUnlock?.requirement).toContain('coins');
    expect(sim.nextUnlock?.requirement).toContain('timber');
    expect(sim.nextUnlock?.requirement).toContain('h focus');
  });
});

describe('placement feedback', () => {
  test('names the real blocked reason', () => {
    const locked = validateDecoration('sakura_grove', 20, 14, 0, ['courtyard'], []);
    expect(locked.ok).toBe(false);
    expect(locked.reason).toBe('Locked plot.');

    const road = validateDecoration('sakura_grove', 0, -20, 0, ['courtyard'], []);
    expect(road.ok).toBe(false);
    expect(road.reason).toBe('Blocked path.');

    const door = validateDecoration('sakura_grove', BUILDINGS.tower.door.x, BUILDINGS.tower.door.z, 0, ['courtyard'], []);
    expect(door.ok).toBe(false);
    expect(door.reason).toBe('Blocks a doorway.');

    const overlap = validateDecoration(
      'sakura_grove', 20, 14, 0, ['courtyard', 'east'],
      [{ x0: 18, x1: 22, z0: 12, z1: 16 }],
    );
    expect(overlap.ok).toBe(false);
    expect(overlap.reason).toBe('Overlaps another shrine or prop.');
  });

  test('accepts a clear lawn on an unlocked plot', () => {
    const ok = validateDecoration('sakura_grove', 20, 14, 0, ['courtyard', 'east'], []);
    expect(ok.ok).toBe(true);
    expect(ok.reason).toBe('');
  });
});
