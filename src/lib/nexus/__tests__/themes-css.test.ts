import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { THEMES } from '@/lib/nexus/themes';

/**
 * Every mood is two records: an entry in `THEMES` (name, blurb, swatches) and a
 * token block in the stylesheets. They are written by hand in different files,
 * so one can exist without the other. A missing block paints a mood that looks
 * like the default, and a mistyped swatch promises colours the mood does not
 * use. These tests read the real CSS and fail on both before a student sees
 * either.
 */

const APP_DIR = new URL('../../../app/', import.meta.url);

interface Block {
  file: string;
  selector: string;
  body: string;
}

/** Every rule in every stylesheet this app ships, flattened. */
function allBlocks(): Block[] {
  const out: Block[] = [];
  for (const file of readdirSync(APP_DIR).filter((name) => name.endsWith('.css'))) {
    // Comments sit right before a selector, and a rule inside `@media` starts
    // after its at-rule; strip the first and keep only the last selector part.
    const text = readFileSync(new URL(file, APP_DIR), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1].split('}').pop()!.replace(/\s+/g, ' ').trim();
      out.push({ file, selector, body: match[2] });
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

/** A literal colour. `var()`, `none` and an empty value all fail. */
const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\([^)]+\)|hsla?\([^)]+\)|oklch\([^)]+\)|color-mix\([^)]+\))$/i;
const REQUIRED_TOKENS = ['background', 'foreground', 'primary', 'card'] as const;

describe('every mood has a stylesheet', () => {
  test('each ThemeId settles its own tokens', () => {
    const missing = THEMES.filter((t) => !tokenBlock(t.id)).map((t) => `${t.id} (${t.label})`);
    expect(missing).toEqual([]);
  });

  test('each token block sets real colours, not a variable or a blank', () => {
    const problems: string[] = [];
    for (const theme of THEMES) {
      const block = tokenBlock(theme.id);
      if (!block) continue; // the test above names it
      for (const name of REQUIRED_TOKENS) {
        const value = token(block, name);
        if (!value) problems.push(`${theme.id}: --${name} is missing`);
        else if (!COLOUR.test(value)) problems.push(`${theme.id}: --${name} is "${value}"`);
      }
    }
    expect(problems).toEqual([]);
  });

  test('the swatch the picker shows is the stock the mood paints', () => {
    const wrong = THEMES.flatMap((theme) => {
      const block = tokenBlock(theme.id);
      if (!block) return [];
      const painted = token(block, 'background').toLowerCase();
      const promised = theme.swatches[0].toLowerCase();
      return painted === promised ? [] : [`${theme.id}: picker ${promised}, css ${painted}`];
    });
    expect(wrong).toEqual([]);
  });

  test('every swatch is a hex colour the browser can paint', () => {
    const bad = THEMES.flatMap((theme) =>
      theme.swatches.filter((c) => !/^#[0-9a-f]{6}$/i.test(c)).map((c) => `${theme.id}: "${c}"`),
    );
    expect(bad).toEqual([]);
  });

  test('no stylesheet carries a mood the picker cannot offer', () => {
    const known = new Set(THEMES.map((t) => t.id as string));
    const strays = new Set<string>();
    for (const block of BLOCKS) {
      for (const match of block.selector.matchAll(/data-theme='([^']+)'/g)) {
        const id = match[1];
        // `dark` is the base :root block, so it needs no attribute selector.
        if (id !== 'dark' && !known.has(id)) strays.add(`${id} in ${block.file}`);
      }
    }
    expect([...strays]).toEqual([]);
  });
});
