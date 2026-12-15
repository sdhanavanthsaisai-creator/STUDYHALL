import { chartPalette } from './constants';
import { isDarkTheme } from './themes';
import type { ThemeId } from './types';

/**
 * Colours for the ECharts canvases.
 *
 * Canvas cannot resolve `var(--token)`, so every chart needs a literal colour.
 * That makes the theme's own light/dark answer the only safe source: the six
 * paper-stock moods (Comic Hero, Frost Light, Paper & Ink, Riso Print,
 * Newsprint, Clay) must get the dark-ink ramp, or their bars, axis text and
 * heatmaps wash out against cream.
 */
export interface ChartThemeInfo {
  dark: boolean;
  text: string;
  subtext: string;
  split: string;
  /** The card stock. Pie and heatmap gaps are drawn in it, and it is opaque,
      so a tooltip never shows a bar through its own text. */
  bg: string;
  palette: string[];
}

/** Alpha values keep small axis text at WCAG AA (4.5:1) on both families. */
export function chartTheme(theme: ThemeId): ChartThemeInfo {
  const dark = isDarkTheme(theme);
  return {
    dark,
    text: dark ? 'rgba(255,255,255,0.86)' : 'rgba(0,0,0,0.80)',
    subtext: dark ? 'rgba(255,255,255,0.62)' : 'rgba(0,0,0,0.58)',
    split: dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)',
    bg: dark ? '#0a0a0c' : '#ffffff',
    palette: chartPalette(dark),
  };
}
