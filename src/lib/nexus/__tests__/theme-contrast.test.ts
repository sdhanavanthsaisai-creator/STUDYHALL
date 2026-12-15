import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { THEMES } from '@/lib/nexus/themes';

/**
 * Body and muted text must stay readable in every mood. The colours are hand
 * written in two stylesheets, so a new mood — or a small change to an old one —
 * can leave grey-on-grey text that only shows up on a student's screen. These
 * tests read the real stylesheet tokens and check them with the WCAG contrast
 * maths, so a weak pair fails before it ships.
 */

const APP_DIR = new URL('../../../app/', import.meta.url);

interface Block {
  selector: string;
  body: string;
}

/** Every rule in every stylesheet this app ships, flattened. */
function allBlocks(): Block[] {
  const out: Block[] = [];
  for (const file of readdirSync(APP_DIR).filter((name) => name.endsWith('.css'))) {
    const text = readFileSync(new URL(file, APP_DIR), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1].split('}').pop()!.replace(/\s+/g, ' ').trim();
      out.push({ selector, body: match[2] });
    }
  }
  return out;
}

const BLOCKS = allBlocks();

/** The rule that sets a mood's tokens. `dark` is the base `:root` block. */
function tokenBlock(id: string): Block | undefined {
  const selector = id === 'dark' ? ':root' : `[data-theme='${id}']`;
  return BLOCKS.find(
    (b) => (b.selector === selector || b.selector === `html${selector}`) && /--background\s*:/.test(b.body),
  );
}

function token(block: Block, name: string): string {
  return block.body.match(new RegExp(`--${name}\\s*:\\s*([^;]+);`))?.[1].trim() ?? '';
}

type Rgb = [number, number, number];

/** `#rgb`, `#rrggbb` and `rgb()/rgba()` — the forms the mood blocks use. */
function parse(value: string): [number, number, number, number] {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const full = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    const n = Number.parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (rgb) {
    const parts = rgb[1].split(',').map((p) => Number.parseFloat(p.trim()));
    return [parts[0], parts[1], parts[2], parts[3] ?? 1];
  }
  throw new Error(`unreadable colour: ${value}`);
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** A translucent text colour sits on its stock, so mix the two first. */
function over(text: string, surface: Rgb): Rgb {
  const [r, g, b, a] = parse(text);
  return [r * a + surface[0] * (1 - a), g * a + surface[1] * (1 - a), b * a + surface[2] * (1 - a)];
}

function contrast(text: string, stock: string): number {
  const [r, g, b, a] = parse(stock);
  if (a !== 1) throw new Error(`stock is translucent: ${stock}`);
  const surface: Rgb = [r, g, b];
  const a1 = luminance(over(text, surface));
  const a2 = luminance(surface);
  return (Math.max(a1, a2) + 0.05) / (Math.min(a1, a2) + 0.05);
}

/** The pairs a student reads on every screen. */
const PAIRS: Array<[text: string, stock: string, meaning: string]> = [
  ['foreground', 'background', 'body text'],
  ['foreground', 'card', 'body text in a card'],
  ['muted-foreground', 'background', 'muted text on the page'],
  ['muted-foreground', 'card', 'muted text in a card'],
  ['card-foreground', 'card', 'card heading'],
  ['primary-foreground', 'primary', 'button label'],
];

describe('text contrast in every mood (WCAG AA 4.5:1)', () => {
  test('each pair is readable in all 16 moods', () => {
    const weak: string[] = [];

    for (const theme of THEMES) {
      const block = tokenBlock(theme.id);
      if (!block) {
        weak.push(`${theme.id}: no token block`);
        continue;
      }
      for (const [textName, stockName, meaning] of PAIRS) {
        const text = token(block, textName);
        const stock = token(block, stockName);
        if (!text || !stock) {
          weak.push(`${theme.id}: --${textName}/--${stockName} is missing`);
          continue;
        }
        const ratio = contrast(text, stock);
        // Round down, so 4.49 never shows up as a pass.
        const shown = Math.floor(ratio * 100) / 100;
        if (shown < 4.5) weak.push(`${theme.id} (${theme.label}): ${meaning} ${shown}:1`);
      }
    }

    expect(weak).toEqual([]);
  });

  test('the contrast maths matches known values', () => {
    // Black on white is the definition of 21:1.
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1);
    // A translucent ink gets weaker as its alpha drops.
    expect(contrast('rgba(0, 0, 0, 0.5)', '#ffffff')).toBeLessThan(
      contrast('rgba(0, 0, 0, 0.7)', '#ffffff'),
    );
  });
});
