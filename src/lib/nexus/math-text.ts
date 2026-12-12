/**
 * Text rules behind `MarkdownMath`, kept free of React and CSS so they can be
 * tested directly. The component runs `prepareMathText` and gives the result to
 * remark-math + KaTeX.
 */

/** `$5 and $6` is money, not math: escape a dollar sign that opens a number. */
const CURRENCY_DOLLAR = /(?<!\\)\$(?=\d)/g;
export function protectCurrency(text: string): string {
  return text.replace(CURRENCY_DOLLAR, '\\$');
}

// remark-math only knows `$…$` and `$$…$$`. Some content uses the LaTeX
// delimiters `\(…\)` (inline) and `\[…\]` (display). Turn those into dollar
// form so one parser handles both styles.
const INLINE_DELIMITED = /\\\(([\s\S]*?)\\\)/g;
const DISPLAY_DELIMITED = /\\\[([\s\S]*?)\\\]/g;

/** Leave code alone: a fence or an inline span may contain `\(` as text. */
function mapOutsideCode(text: string, fn: (chunk: string) => string): string {
  return text
    .split(/(^```[\s\S]*?^```)/m)
    .map((part) =>
      part.startsWith('```')
        ? part
        : part
            .split(/(`[^`\n]*`)/)
            .map((s) => (s.startsWith('`') ? s : fn(s)))
            .join(''),
    )
    .join('');
}

export function normalizeLatexDelimiters(text: string): string {
  return mapOutsideCode(text, (chunk) =>
    chunk
      .replace(DISPLAY_DELIMITED, (_m, body: string) => `\n\n$$\n${body.trim()}\n$$\n\n`)
      .replace(INLINE_DELIMITED, (_m, body: string) => `$${body.trim()}$`),
  );
}

/** The whole pipeline the renderer applies before parsing: money first, then delimiters. */
export function prepareMathText(text: string): string {
  return normalizeLatexDelimiters(protectCurrency(text));
}
