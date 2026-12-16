import { escapeText, escapeUrl } from './escape.ts';

/**
 * Rich text from the clipboard (Word, Google Docs, web pages, chatbots) to
 * LaTeX (ADR 0030, #88). The HTML is untrusted: the browser parses it with
 * DOMParser into a detached document, which is copied into this plain tree
 * (dom-tree.ts) and never inserted anywhere. Pure, so it runs in Node tests.
 */

export type HtmlNode =
  | { type: 'text'; value: string }
  | {
      type: 'element';
      tag: string;
      attrs: Record<string, string>;
      children: HtmlNode[];
    };
type Element = Extract<HtmlNode, { type: 'element' }>;

const SECTIONS = ['section', 'subsection', 'subsubsection', 'paragraph'];
const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
const BLOCKS = new Set([
  ...HEADINGS,
  'p',
  'div',
  'ul',
  'ol',
  'li',
  'table',
  'pre',
  'blockquote',
  'hr',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'body',
]);
/** Nothing of these is pasted. */
const SKIP = new Set([
  'script',
  'style',
  'head',
  'title',
  'meta',
  'link',
  'img',
  'svg',
  'video',
  'audio',
  'iframe',
  'object',
  'template',
  'button',
  'input',
  'select',
  'textarea',
]);

const style = (e: Element, prop: string): string | undefined => {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(
    e.attrs.style ?? ''
  );
  return m?.[1].trim().toLowerCase();
};
const hasClass = (e: Element, c: string) =>
  (e.attrs.class ?? '').split(/\s+/).includes(c);

function isBlock(n: HtmlNode): boolean {
  if (n.type !== 'element') return false;
  if (BLOCKS.has(n.tag) || isWordListItem(n) || isDisplayMath(n)) return true;
  return n.children.some(isBlock);
}

const isWordListItem = (e: HtmlNode) =>
  e.type === 'element' &&
  e.tag === 'p' &&
  ((e.attrs.class ?? '').startsWith('MsoListParagraph') ||
    /mso-list:\s*l\d/.test(e.attrs.style ?? ''));

const isDisplayMath = (e: HtmlNode) =>
  e.type === 'element' &&
  (hasClass(e, 'katex-display') ||
    (e.tag === 'math' && e.attrs.display === 'block'));

/** TeX source a maths element carries (KaTeX, MathJax, MathML annotation). */
function texOf(n: HtmlNode): string | null {
  if (n.type !== 'element') return null;
  if (
    n.tag === 'annotation' &&
    (n.attrs.encoding ?? '').toLowerCase() === 'application/x-tex'
  )
    return textOf(n).trim();
  for (const c of n.children) {
    const t = texOf(c);
    if (t !== null) return t;
  }
  return null;
}

function textOf(n: HtmlNode): string {
  return n.type === 'text' ? n.value : n.children.map(textOf).join('');
}

interface Style {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  mono: boolean;
}
const PLAIN: Style = {
  bold: false,
  italic: false,
  underline: false,
  mono: false,
};

function inline(nodes: HtmlNode[], s: Style): string {
  return nodes.map((n) => inlineNode(n, s)).join('');
}

function inlineNode(n: HtmlNode, s: Style): string {
  if (n.type === 'text') return escapeText(n.value.replace(/[ \t\r\n]+/g, ' '));
  if (SKIP.has(n.tag) || n.tag.includes(':')) return '';
  if (style(n, 'mso-list') === 'ignore') return '';
  if (hasClass(n, 'katex-html') || n.attrs['aria-hidden'] === 'true') return '';
  if (n.tag === 'math' || hasClass(n, 'katex')) {
    const tex = texOf(n);
    return tex === null ? escapeText(textOf(n)) : `$${tex}$`;
  }
  if (n.tag === 'br') return '\\\\\n';
  if (n.tag === 'a') {
    const text = inline(n.children, s).trim();
    const href = n.attrs.href ?? '';
    if (!/^(https?:|mailto:)/i.test(href)) return text;
    return text === escapeText(href) || !text
      ? `\\url{${escapeUrl(href)}}`
      : `${text} (\\url{${escapeUrl(href)}})`;
  }
  const weight = style(n, 'font-weight');
  const bold =
    weight !== undefined
      ? weight === 'bold' || weight === 'bolder' || Number(weight) >= 600
      : n.tag === 'b' || n.tag === 'strong' || s.bold;
  const fontStyle = style(n, 'font-style');
  const italic =
    fontStyle !== undefined
      ? fontStyle === 'italic' || fontStyle === 'oblique'
      : n.tag === 'i' || n.tag === 'em' || n.tag === 'cite' || s.italic;
  const underline =
    s.underline ||
    n.tag === 'u' ||
    /underline/.test(style(n, 'text-decoration') ?? '');
  const mono =
    s.mono ||
    ['code', 'tt', 'kbd', 'samp'].includes(n.tag) ||
    /mono|courier|consolas/.test(style(n, 'font-family') ?? '');
  const next: Style = { bold, italic, underline, mono };
  let body = inline(n.children, next);
  if (!body.trim()) return body;
  if (mono && !s.mono) body = `\\texttt{${body}}`;
  if (underline && !s.underline) body = `\\underline{${body}}`;
  if (italic && !s.italic) body = `\\emph{${body}}`;
  if (bold && !s.bold) body = `\\textbf{${body}}`;
  // Content inside a style switched off (Google Docs' normal-weight <b>)
  // needs no command: LaTeX has no "unbold" in running text.
  return body;
}

/** A paragraph's text: no trailing break, no spaces at its ends. */
const paragraph = (s: string) =>
  s
    .replace(/(\\\\\n)+$/, '')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .trim();

interface Ctx {
  top: number;
}

function blocks(nodes: HtmlNode[], ctx: Ctx, pad = ''): string[] {
  const out: string[] = [];
  let run: HtmlNode[] = [];
  const flush = () => {
    const text = paragraph(inline(run, PLAIN));
    if (text) out.push(text);
    run = [];
  };
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!isBlock(n)) {
      if (n.type === 'element' && n.tag === 'br' && !run.length) continue;
      run.push(n);
      continue;
    }
    flush();
    const e = n as Element;
    if (isWordListItem(e)) {
      const items: Element[] = [];
      while (i < nodes.length && isWordListItem(nodes[i]))
        items.push(nodes[i++] as Element);
      i--;
      const ordered = items.some((it) =>
        it.children.some(
          (c) =>
            c.type === 'element' &&
            style(c, 'mso-list') === 'ignore' &&
            /^\s*[\dA-Za-z]+[.)]/.test(textOf(c))
        )
      );
      const env = ordered ? 'enumerate' : 'itemize';
      out.push(
        [
          `${pad}\\begin{${env}}`,
          ...items.map(
            (it) => `${pad}  \\item ${paragraph(inline(it.children, PLAIN))}`
          ),
          `${pad}\\end{${env}}`,
        ].join('\n')
      );
      continue;
    }
    out.push(...block(e, ctx, pad));
  }
  flush();
  return out;
}

function block(e: Element, ctx: Ctx, pad: string): string[] {
  if (SKIP.has(e.tag) || e.tag === 'hr') return [];
  if (isDisplayMath(e)) {
    const tex = texOf(e);
    return tex === null ? [] : [`\\[\n${tex}\n\\]`];
  }
  const h = HEADINGS.indexOf(e.tag);
  if (h >= 0) {
    const level = Math.min(Math.max(h - ctx.top, 0), SECTIONS.length - 1);
    const title = paragraph(
      inline(e.children, { ...PLAIN, bold: true }).replace(/\\\\\n/g, ' ')
    );
    return title ? [`\\${SECTIONS[level]}{${title}}`] : [];
  }
  if (e.tag === 'ul' || e.tag === 'ol') {
    const env = e.tag === 'ol' ? 'enumerate' : 'itemize';
    const lines = [`${pad}\\begin{${env}}`];
    for (const li of e.children) {
      if (li.type !== 'element' || li.tag !== 'li') continue;
      const own = li.children.filter(
        (c) => !(c.type === 'element' && (c.tag === 'ul' || c.tag === 'ol'))
      );
      const text = blocks(own, ctx).join(' ').replace(/\n\n/g, ' ');
      lines.push(`${pad}  \\item ${text}`);
      for (const c of li.children)
        if (c.type === 'element' && (c.tag === 'ul' || c.tag === 'ol'))
          lines.push(...block(c, ctx, `${pad}  `));
    }
    lines.push(`${pad}\\end{${env}}`);
    return [lines.join('\n')];
  }
  if (e.tag === 'pre')
    return [
      `\\begin{verbatim}\n${textOf(e).replace(/\n$/, '')}\n\\end{verbatim}`,
    ];
  if (e.tag === 'blockquote')
    return [
      `\\begin{quote}\n${blocks(e.children, ctx).join('\n\n')}\n\\end{quote}`,
    ];
  if (e.tag === 'table') return [table(e)];
  return blocks(e.children, ctx, pad);
}

function table(t: Element): string {
  const rows: Element[] = [];
  const collect = (n: HtmlNode) => {
    if (n.type !== 'element') return;
    if (n.tag === 'tr') rows.push(n);
    else n.children.forEach(collect);
  };
  t.children.forEach(collect);
  const cellsOf = (r: Element) =>
    r.children.filter(
      (c): c is Element =>
        c.type === 'element' && (c.tag === 'td' || c.tag === 'th')
    );
  const span = (c: Element) => Math.max(1, Number(c.attrs.colspan) || 1);
  const columns = Math.max(
    1,
    ...rows.map((r) => cellsOf(r).reduce((n, c) => n + span(c), 0))
  );
  const lines = [`\\begin{tabular}{${'l'.repeat(columns)}}`, '\\hline'];
  rows.forEach((r, i) => {
    const cells = cellsOf(r).map((c) => {
      const text = paragraph(inline(c.children, PLAIN)).replace(/\\\\\n/g, ' ');
      return span(c) > 1 ? `\\multicolumn{${span(c)}}{l}{${text}}` : text;
    });
    lines.push(`${cells.join(' & ')} \\\\`);
    if (i === 0 && cellsOf(r).every((c) => c.tag === 'th'))
      lines.push('\\hline');
  });
  lines.push('\\hline', '\\end{tabular}');
  return lines.join('\n');
}

/** The highest heading level used, which becomes \section. */
function topHeading(n: HtmlNode): number {
  if (n.type !== 'element') return HEADINGS.length;
  const own = HEADINGS.indexOf(n.tag);
  return Math.min(
    own >= 0 ? own : HEADINGS.length,
    ...n.children.map(topHeading)
  );
}

export function htmlToLatex(root: HtmlNode): string {
  const ctx: Ctx = { top: topHeading(root) };
  return blocks([root], ctx).join('\n\n');
}

/** Where pasted HTML came from, for the notice. */
export function htmlOrigin(html: string): string {
  if (/urn:schemas-microsoft-com:office|class="?Mso/i.test(html)) return 'Word';
  if (/docs-internal-guid/.test(html)) return 'Google Docs';
  return 'the copied page';
}
