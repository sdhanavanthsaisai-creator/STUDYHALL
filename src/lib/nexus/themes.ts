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
  /** Shown with a "New" tag in the Appearance grid and the topbar menu. */
  isNew?: boolean;
  swatches: [string, string, string];
}

/* The two newest moods lead the list, so they are the first thing the picker
   shows. The rest keep their original order. */
export const THEMES: ThemeDef[] = [
  { id: 'comic', label: 'Comic Hero', blurb: 'Newsprint cream, bold red ink, halftone dots.', dark: false, isNew: true, swatches: ['#f3ece0', '#d92e2e', '#0b6cf0'] },
  { id: 'hud', label: 'Holo HUD', blurb: 'Deep navy, cyan ink, thin rings and corner brackets.', dark: true, isNew: true, swatches: ['#060b14', '#5ff0ff', '#7fb2ff'] },

  { id: 'dark', label: 'Obsidian Cyber Glass', blurb: 'Black glass, white ink, moonlight aurora.', dark: true, swatches: ['#000000', '#ffffff', '#c9c9c9'] },
  { id: 'light', label: 'Frost Light', blurb: 'Daylight paper with black ink.', dark: false, swatches: ['#f1f1f1', '#000000', '#c9c9c9'] },
  { id: 'oled', label: 'OLED Void', blurb: 'True black for battery and contrast.', dark: true, swatches: ['#000000', '#ffffff', '#8a8a8a'] },
  { id: 'cyberpunk', label: 'Graphite Fog', blurb: 'Graphite panels, softened ink.', dark: true, swatches: ['#101014', '#f1f1f1', '#9aa0a6'] },

  /* ── the ten earlier moods ─────────────────────────────────────────────── */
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

/** The mood an unknown id falls back to. Never the first entry by position. */
const FALLBACK_THEME = THEMES.find((t) => t.id === 'dark') ?? THEMES[0];

export const THEME_IDS: ThemeId[] = THEMES.map((t) => t.id);
export const DARK_THEME_IDS: ThemeId[] = THEMES.filter((t) => t.dark).map((t) => t.id);

export function isDarkTheme(id: string | null | undefined): boolean {
  return DARK_THEME_IDS.includes(id as ThemeId);
}

export function isThemeId(id: string | null | undefined): id is ThemeId {
  return THEME_IDS.includes(id as ThemeId);
}

export function themeById(id: string | null | undefined): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? FALLBACK_THEME;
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

interface RevealPoint {
  x: number;
  y: number;
}

/** The View Transitions entry point, which older browsers do not ship. */
type ViewTransitionHost = Document & {
  startViewTransition?: (update: () => void) => unknown;
};

function reducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Switches the mood with a circular wipe that opens from the swatch the student
 * tapped, or from the centre when there is no tap point (the palette).
 *
 * One guard covers every easy path: motion off, a reduced-motion preference and
 * a browser without View Transitions all swap at once with no wipe. `commit`
 * runs in the same update as the document change, so the wipe never shows a
 * half-applied theme.
 */
export function revealThemeSwitch(id: ThemeId, commit?: () => void, point?: RevealPoint): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const apply = () => {
    applyThemeToDocument(id);
    commit?.();
  };

  const start = (document as ViewTransitionHost).startViewTransition;
  if (root.dataset.motion === 'off' || reducedMotion() || typeof start !== 'function') {
    apply();
    return;
  }

  const width = window.innerWidth;
  const height = window.innerHeight;
  const x = Math.round(point?.x ?? width / 2);
  const y = Math.round(point?.y ?? height / 2);
  const radius = Math.round(Math.hypot(Math.max(x, width - x), Math.max(y, height - y)));

  root.style.setProperty('--nxs-reveal-x', `${x}px`);
  root.style.setProperty('--nxs-reveal-y', `${y}px`);
  root.style.setProperty('--nxs-reveal-r', `${radius}px`);

  start.call(document, apply);
}
