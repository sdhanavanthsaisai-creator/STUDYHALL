import type { ThemeId } from './types';

/**
 * One manifest for every mood. Adding a theme now means adding an entry here and
 * a token block in `appearance.css` — the picker, the command palette, the boot
 * whitelist and the `dark` class all read from this list.
 */
export interface ThemeDef {
  id: ThemeId;
  label: string;
  blurb: string;
  dark: boolean;
  swatches: [string, string, string];
}

export const THEMES: ThemeDef[] = [
  { id: 'dark', label: 'Obsidian Cyber Glass', blurb: 'Black glass, white ink, moonlight aurora.', dark: true, swatches: ['#000000', '#ffffff', '#c9c9c9'] },
  { id: 'light', label: 'Frost Light', blurb: 'Daylight paper with black ink.', dark: false, swatches: ['#f1f1f1', '#000000', '#c9c9c9'] },
  { id: 'oled', label: 'OLED Void', blurb: 'True black for battery and contrast.', dark: true, swatches: ['#000000', '#ffffff', '#8a8a8a'] },
  { id: 'cyberpunk', label: 'Graphite Fog', blurb: 'Graphite panels, softened ink.', dark: true, swatches: ['#101014', '#f1f1f1', '#9aa0a6'] },

  /* ── the ten new moods ─────────────────────────────────────────────────── */
  { id: 'paper', label: 'Paper & Ink', blurb: 'Warm archive paper, serif headings, no glow.', dark: false, swatches: ['#f6f1e7', '#1a1613', '#a8977f'] },
  { id: 'phosphor', label: 'Terminal Phosphor', blurb: 'Green mono screen with a scanline sheen.', dark: true, swatches: ['#04110a', '#7cffb2', '#2f7a55'] },
  { id: 'sakura', label: 'Sakura Dusk', blurb: 'Dusk lavender with petal-pink ink.', dark: true, swatches: ['#241826', '#ffc7de', '#7a5570'] },
  { id: 'deepsea', label: 'Deep Sea', blurb: 'Navy depth with a teal bioluminescent accent.', dark: true, swatches: ['#04121a', '#6fe3d2', '#2b5a68'] },
  { id: 'lamp', label: 'Desk Lamp', blurb: 'Amber light thrown from the top-left corner.', dark: true, swatches: ['#1a140c', '#ffc46b', '#6b5433'] },
  { id: 'blueprint', label: 'Blueprint', blurb: 'Drafting grid on navy, technical mono labels.', dark: true, swatches: ['#071a2e', '#7fc4ff', '#2f5f8a'] },
  { id: 'riso', label: 'Riso Print', blurb: 'Two inks, warm stock, deliberate misregistration.', dark: false, swatches: ['#f4efe6', '#16110f', '#ff4a2e'] },
  { id: 'newsprint', label: 'Newsprint', blurb: 'Halftone grey, rules instead of cards.', dark: false, swatches: ['#ede9e1', '#141210', '#7d766b'] },
  { id: 'arcade', label: 'Arcade CRT', blurb: 'Near-black cabinet with a chromatic fringe.', dark: true, swatches: ['#05060f', '#e8ecff', '#6b7cff'] },
  { id: 'clay', label: 'Clay', blurb: 'Soft extruded surfaces, no glass at all.', dark: false, swatches: ['#efe7de', '#2b2118', '#c3ac96'] },
];

export const THEME_IDS: ThemeId[] = THEMES.map((t) => t.id);
export const DARK_THEME_IDS: ThemeId[] = THEMES.filter((t) => t.dark).map((t) => t.id);

export function isDarkTheme(id: string | null | undefined): boolean {
  return DARK_THEME_IDS.includes(id as ThemeId);
}

export function isThemeId(id: string | null | undefined): id is ThemeId {
  return THEME_IDS.includes(id as ThemeId);
}

export function themeById(id: string | null | undefined): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

/** Applies a theme (and its derived colour-scheme) to the document root. */
export function applyThemeToDocument(id: ThemeId): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const def = themeById(id);
  root.setAttribute('data-theme', def.id);
  root.classList.toggle('dark', def.dark);
  root.style.colorScheme = def.dark ? 'dark' : 'light';
}
