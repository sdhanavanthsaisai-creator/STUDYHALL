'use client';

/**
 * Markdown with LaTeX math, for every place the app shows Markdown.
 *
 * Content comes from the coach, notes and report exports, so formulas arrive
 * as `$x$` / `$$…$$`, and also as `\(x\)` / `\[…\]` from other tools. KaTeX
 * typesets them; without it the source showed as plain text. `remarkBreaks`
 * keeps single line breaks, and a dollar sign in front of a number is treated
 * as money, not as the start of a formula.
 */

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkBreaks from 'remark-breaks';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { cn } from '@/lib/utils';
import { prepareMathText } from '@/lib/nexus/math-text';

// A display formula is centred with a 1em margin by KaTeX; tighten it for a
// chat bubble and let a wide one scroll instead of overflowing the card.
const MATH_STYLES = '[&_.katex-display]:my-2 [&_.katex-display]:overflow-x-auto';

export function MarkdownMath({ content, className }: { content: string; className?: string }) {
  return (
    <div className={cn(MATH_STYLES, className)}>
      <ReactMarkdown
        remarkPlugins={[remarkMath, remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeKatex]}
      >
        {prepareMathText(content)}
      </ReactMarkdown>
    </div>
  );
}
