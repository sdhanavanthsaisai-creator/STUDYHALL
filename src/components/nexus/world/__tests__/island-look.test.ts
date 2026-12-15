import { describe, expect, test } from 'bun:test';
import {
  SEASON_PALETTES, islandLookForDate, islandLookForHour, lanternGlowFor, skyColorFor,
} from '../island-look';

describe('island look rules', () => {
  test('season follows the sim calendar (0-based months)', () => {
    expect(islandLookForHour(2, 10).season).toBe('spring'); // March
    expect(islandLookForHour(4, 10).season).toBe('spring'); // May
    expect(islandLookForHour(5, 10).season).toBe('summer'); // June
    expect(islandLookForHour(7, 10).season).toBe('summer'); // August
    expect(islandLookForHour(8, 10).season).toBe('autumn'); // September
    expect(islandLookForHour(10, 10).season).toBe('autumn'); // November
    expect(islandLookForHour(11, 10).season).toBe('winter'); // December
    expect(islandLookForHour(1, 10).season).toBe('winter'); // February
  });

  test('time phase matches the sim clock and drives lantern glow', () => {
    expect(islandLookForHour(3, 8).phase).toBe('morning');
    expect(islandLookForHour(3, 14).phase).toBe('afternoon');
    expect(islandLookForHour(3, 18).phase).toBe('evening');
    expect(islandLookForHour(3, 22).phase).toBe('night');
    expect(islandLookForHour(3, 2).phase).toBe('night');
    expect(lanternGlowFor('morning')).toBe(0);
    expect(lanternGlowFor('afternoon')).toBe(0);
    expect(lanternGlowFor('evening')).toBe(1);
    expect(lanternGlowFor('night')).toBe(1);
    expect(islandLookForHour(3, 18).lanternGlow).toBe(1);
    expect(islandLookForHour(3, 22).lanternGlow).toBe(1);
    expect(islandLookForHour(3, 10).lanternGlow).toBe(0);
  });

  test('derives the look from a real Date', () => {
    const date = new Date(2026, 9, 12, 19, 30); // October, evening
    const look = islandLookForDate(date);
    expect(look.season).toBe('autumn');
    expect(look.phase).toBe('evening');
    expect(look.lanternGlow).toBe(1);
    expect(look.hour).toBeCloseTo(19.5, 5);
  });

  test('every season has distinct particles and sky colors', () => {
    const seasons = ['spring', 'summer', 'autumn', 'winter'] as const;
    const colors = seasons.map((s) => SEASON_PALETTES[s].particles.color);
    expect(new Set(colors).size).toBe(4);
    expect(SEASON_PALETTES.spring.particles.kind).toBe('petal');
    expect(SEASON_PALETTES.summer.particles.kind).toBe('pollen');
    expect(SEASON_PALETTES.autumn.particles.kind).toBe('leaf');
    expect(SEASON_PALETTES.winter.particles.kind).toBe('snow');
    for (const s of seasons) {
      const p = SEASON_PALETTES[s].particles;
      expect(p.count).toBeGreaterThan(0);
      expect(p.size).toBeGreaterThan(0);
      expect(p.opacity).toBeGreaterThan(0);
      expect(skyColorFor(s, 'evening')).not.toBe(skyColorFor(s, 'night'));
      expect(skyColorFor(s, 'day' as never, false)).toBe(SEASON_PALETTES[s].sky.day);
    }
    // Pairings the user asked for: spring pink petals, amber autumn, white winter.
    expect(SEASON_PALETTES.spring.particles.color).toBe('#ffc4d8');
    expect(SEASON_PALETTES.autumn.particles.color).toBe('#e8a23a');
    expect(SEASON_PALETTES.winter.particles.color).toBe('#ffffff');
    // Break keeps its own mood sky.
    expect(skyColorFor('spring', 'night', true)).toBe('#3d2431');
  });
});
