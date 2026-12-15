import { describe, expect, test } from 'bun:test';
import { THEMES } from '@/lib/nexus/themes';
import { chartTheme } from '@/lib/nexus/chart-theme';

/**
 * Charts paint on a canvas, so they cannot read `var(--ink-…)`. They take a
 * literal colour from `chartTheme`, and the light/dark answer comes from the
 * mood list. A single wrong answer turns every axis label and bar of a light
 * mood into pale grey on cream, which is what these tests guard.
 */

/** Composite a translucent colour over an opaque one, then WCAG contrast. */
function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function parse(color: string): [number, number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) {
    const n = Number.parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(color);
  if (!rgba) throw new Error(`unreadable colour: ${color}`);
  const parts = rgba[1].split(',').map((p) => Number.parseFloat(p.trim()));
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}
function over(color: string, surface: string): [number, number, number] {
  const [r, g, b, a] = parse(color);
  const [br, bg, bb] = parse(surface);
  return [r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a)];
}
function contrast(text: string, surface: string): number {
  const a = luminance(over(text, surface));
  const b = luminance(parse(surface).slice(0, 3) as [number, number, number]);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** The moods with cream or paper stock, which need the dark ink ramp. */
const LIGHT_MOODS = ['comic', 'light', 'paper', 'riso', 'newsprint', 'clay'] as const;

describe('chart theme', () => {
  test('a light mood gets the dark ink ramp, a dark mood the light ramp', () => {
    for (const theme of THEMES) {
      const [red] = parse(chartTheme(theme.id).palette[0]);
      // A dark mood draws light bars; a light mood draws ink bars.
      if (theme.dark) expect(red).toBeGreaterThan(200);
      else expect(red).toBeLessThan(60);
    }
  });

  test('every light mood is drawn light', () => {
    for (const id of LIGHT_MOODS) {
      expect(chartTheme(id).dark).toBe(false);
    }
  });

  test('axis text stays readable on every stock (WCAG AA)', () => {
    const weak = THEMES.filter((t) => {
      const info = chartTheme(t.id);
      return contrast(info.text, info.bg) < 4.5 || contrast(info.subtext, info.bg) < 4.5;
    }).map((t) => t.id);
    expect(weak).toEqual([]);
  });
});
