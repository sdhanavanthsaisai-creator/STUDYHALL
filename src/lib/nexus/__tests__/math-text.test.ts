import { describe, expect, test } from 'bun:test';
import {
  normalizeLatexDelimiters,
  prepareMathText,
  protectCurrency,
} from '@/lib/nexus/math-text';

/**
 * The rules behind `MarkdownMath`. Each one exists because the raw source once
 * showed up as text in a note or a coach message.
 */
describe('math text', () => {
  describe('money stays money', () => {
    test('a dollar sign in front of a number is escaped', () => {
      expect(protectCurrency('Costs $5 and $6')).toBe('Costs \\$5 and \\$6');
    });

    test('a formula is left alone', () => {
      expect(protectCurrency('Solve $x^2 = 4$')).toBe('Solve $x^2 = 4$');
    });

    test('an escaped dollar sign is not escaped twice', () => {
      expect(protectCurrency('Already \\$5')).toBe('Already \\$5');
    });
  });

  describe('\\( … \\) inline formulas', () => {
    test('become dollar form', () => {
      expect(normalizeLatexDelimiters('Inline \\(x^2\\) here')).toBe('Inline $x^2$ here');
    });

    test('may run over more than one line', () => {
      expect(normalizeLatexDelimiters('\\(a +\nb\\)')).toBe('$a +\nb$');
    });
  });

  describe('\\[ … \\] display formulas', () => {
    test('become their own block, so remark-math treats them as display', () => {
      expect(normalizeLatexDelimiters('\\[ x^2 \\]')).toBe('\n\n$$\nx^2\n$$\n\n');
    });

    test('keep the text around them', () => {
      expect(normalizeLatexDelimiters('Before \\[ a=b \\] after')).toBe('Before \n\n$$\na=b\n$$\n\n after');
    });
  });

  describe('code is not translated', () => {
    test('an inline code span keeps its backslashes', () => {
      expect(normalizeLatexDelimiters('Code `\\(not math\\)` here')).toBe('Code `\\(not math\\)` here');
    });

    test('a fenced block keeps its backslashes', () => {
      const fenced = '```\n\\(x\\)\n\\[ y \\]\n```';
      expect(normalizeLatexDelimiters(fenced)).toBe(fenced);
    });

    test('a formula next to a code span still converts', () => {
      expect(normalizeLatexDelimiters('`code` and \\(x\\)')).toBe('`code` and $x$');
    });
  });

  describe('the full pipeline', () => {
    test('money and a formula in one message', () => {
      expect(prepareMathText('Watching at 0:42: \\(\\det(A-\\lambda I)=0\\), costs $5')).toBe(
        'Watching at 0:42: $\\det(A-\\lambda I)=0$, costs \\$5',
      );
    });

    test('a display formula and money together', () => {
      expect(prepareMathText('$5 ticket\n\\[ a^2 + b^2 = c^2 \\]')).toBe(
        '\\$5 ticket\n\n\n$$\na^2 + b^2 = c^2\n$$\n\n',
      );
    });
  });
});
