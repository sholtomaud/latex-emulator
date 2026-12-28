/**
 * The document as one accessible HTML file (ADR 0046): real headings, lists,
 * tables with header cells, figures with their descriptions, MathML, and
 * links between footnotes, contents and text. It flows to any width and
 * takes no scripts, fonts or requests. Pure.
 */
import type { HChild, HElement } from '../render/hnode.ts';
import { h } from '../render/hnode.ts';
import { textOf } from '../render/sources.ts';
import { mathText } from './math-text.ts';
import {
  classesOf,
  codeOf,
  codeText,
  elementsOf,
  has,
  headerRows,
  isDrawing,
  isElement,
  plainText,
  rowsOf,
} from './semantics.ts';

export interface HtmlInput {
  tree: HElement;
  title: string;
  lang: string;
  /** The pictures by name, as data: URLs. */
  images: Record<string, string>;
}

const CSS = `:root{color-scheme:light dark}
body{margin:0 auto;padding:1.5rem 1rem 4rem;max-width:44rem;font:1.0625rem/1.6 Georgia,"Times New Roman",serif}
h1,h2,h3,h4{line-height:1.25;margin:2rem 0 .5rem}
header{text-align:center}
p{margin:0 0 1rem}
a{text-underline-offset:.15em}
a:focus-visible{outline:3px solid;outline-offset:2px}
figure{margin:1.5rem 0;overflow-x:auto}
figcaption{margin:.5rem 0;font-size:.9375rem}
img{max-width:100%;height:auto;background:#fff}
table{border-collapse:collapse;margin:0 auto}
th,td{padding:.25rem .75rem;text-align:left;vertical-align:baseline}
thead{border-bottom:1px solid}
.c{text-align:center}.r{text-align:right}
pre{overflow-x:auto;padding:.75rem;border:1px solid;font-size:.875rem;line-height:1.4}
.eq{display:flex;align-items:center;gap:1rem;margin:1rem 0;overflow-x:auto}
.eq>.row{flex:1;text-align:center}
.plain{list-style:none;padding-left:1.5rem}
.sc{font-variant:small-caps}
.alg p{margin:0}
.box{display:inline-block;padding:1rem;border:1px solid}`;

/** Text styles that mean something, or that a reader expects to see. */
const STYLES: Record<string, string> = {
  bf: 'b',
  'runin-heading': 'b',
  it: 'i',
  sl: 'i',
  em: 'em',
  tt: 'code',
};
const VOID = new Set(['br', 'hr', 'img', 'meta']);

const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function write(n: HChild): string {
  const text = textOf(n);
  if (text !== null) return escape(text);
  const { tag, attrs, children } = n as HElement;
  const list = Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${escape(v)}"`)
    .join('');
  if (VOID.has(tag)) return `<${tag}${list}>`;
  return `<${tag}${list}>${children.map(write).join('')}</${tag}>`;
}

/** How a list's own numbers are written, when they are the usual ones. */
function numbering(labels: string[]): { type: string } | null {
  const roman = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
  const kinds: [string, (n: number) => string][] = [
    ['1', (n) => `${n}.`],
    ['a', (n) => `(${String.fromCharCode(96 + n)})`],
    ['i', (n) => `${roman[n - 1]}.`],
    ['A', (n) => `${String.fromCharCode(64 + n)}.`],
  ];
  for (const [type, label] of kinds)
    if (labels.every((l, i) => l === label(i + 1))) return { type };
  return null;
}

class Page {
  private images: Record<string, string>;
  private headings: { text: string; id: string }[] = [];
  /** The next heading to write. */
  private at = 0;
  /** Each mark's and note's number, in the order they are met. */
  private marks = 0;
  private linked = 0;

  constructor(tree: HElement, images: Record<string, string>) {
    this.images = images;
    const visit = (el: HElement) => {
      if (/^h[2-4]$/.test(el.tag))
        this.headings.push({
          text: plainText(el),
          id: `section-${this.headings.length + 1}`,
        });
      else elementsOf(el).forEach(visit);
      if (
        has(el, 'footnotes') &&
        elementsOf(el).every((p) => {
          const [mark] = elementsOf(p);
          return mark && has(mark, 'footnote-mark');
        })
      )
        this.linked = elementsOf(el).length;
    };
    visit(tree);
    // Marks and notes must agree one to one to be linked.
    if (this.linked !== this.count(tree)) this.linked = 0;
  }

  /** The footnote marks in the text. */
  private count(el: HElement): number {
    if (has(el, 'footnotes')) return 0;
    if (has(el, 'footnote-mark')) return 1;
    return elementsOf(el).reduce((n, c) => n + this.count(c), 0);
  }

  all(nodes: HChild[]): HChild[] {
    return nodes.flatMap((n) => this.node(n));
  }

  private node(n: HChild): HChild[] {
    const text = textOf(n);
    if (text !== null) return [text];
    const el = n as HElement;
    const inside = () => this.all(el.children);
    const cls = classesOf(el);
    const is = (c: string) => cls.includes(c);
    switch (el.tag) {
      case 'math':
        return [this.math(el)];
      case 'img':
        return [this.image(el)];
      case 'table':
        return [this.table(el)];
      case 'h2':
      case 'h3':
      case 'h4':
        return [this.heading(el)];
      case 'ul':
      case 'ol':
        return [this.list(el)];
      case 'br':
      case 'hr':
        return [h(el.tag)];
      case 'sup':
        return [h('sup', {}, is('footnote-mark') ? this.mark(el) : inside())];
      case 'pre':
        return [h('pre', {}, inside())];
      case 'em':
      case 'u':
      case 'code':
      case 'blockquote':
        return [h(el.tag, {}, inside())];
      case 'header':
        return [h('header', {}, inside())];
    }
    if (is('footnotes'))
      return [
        h('section', { role: 'doc-endnotes', 'aria-label': 'Footnotes' }, [
          h('hr'),
          ...elementsOf(el).map((p, i) => this.note(p, i + 1)),
        ]),
      ];
    if (is('title') || is('els-title')) return [h('h1', {}, inside())];
    if (is('abstract-title') || is('els-abstract-title'))
      return [h('h2', {}, inside())];
    if (is('author') && !is('els-authors')) return [h('p', {}, inside())];
    if (is('date')) return [h('p', {}, inside())];
    if (is('caption')) return [h('figcaption', {}, inside())];
    if (is('float') || is('lstlisting')) return [this.figure(el)];
    if (is('math-display')) return [this.display(el)];
    if (is('toc')) return [this.contents(el)];
    if (is('lst-code')) return [h('pre', {}, [h('code', {}, [codeText(el)])])];
    if (is('lstinline')) return [h('code', {}, [codeOf(el)])];
    if (is('placeholder')) return [this.box(el, plainText(el))];
    if (is('algorithmic')) return [h('div', { class: 'alg' }, inside())];
    if (is('alg-line')) return [this.line(el)];
    if (el.tag === 'p') return [h('p', {}, inside())];
    if (is('secnum')) return [`${plainText(el)} `];
    if (el.tag === 'span') return this.styled(cls, inside());
    if (is('pagebreak')) return [];
    // Boxes for layout only: their content goes on its own.
    return inside();
  }

  private styled(cls: string[], children: HChild[]): HChild[] {
    let out = children;
    for (const c of cls) {
      if (STYLES[c]) out = [h(STYLES[c], {}, out)];
      if (c === 'sc') out = [h('span', { class: 'sc' }, out)];
      if (c === 'runin-heading') out.push(' ');
    }
    return out;
  }

  private math(el: HElement): HElement {
    return {
      ...el,
      attrs: { ...el.attrs, alttext: mathText(el) },
    };
  }

  private image(el: HElement): HElement {
    const { alt: name } = el.attrs;
    const src = this.images[name];
    if (!src) return this.box(el, name);
    const width = /(?:^|; )width: ([\d.]+)pt/.exec(el.attrs.style ?? '')?.[1];
    return h('img', {
      src,
      alt: el.attrs['data-alt'] ?? name,
      ...(width
        ? { width: String(Math.round((Number(width) * 96) / 72)) }
        : {}),
    });
  }

  /** A picture browsers can't show: what it shows, in words. */
  private box(el: HElement, name: string): HElement {
    return h('span', { class: 'box' }, [
      `[Figure: ${el.attrs['data-alt'] || name}]`,
    ]);
  }

  private heading(el: HElement): HElement {
    const { id } = this.headings[this.at++];
    return h(el.tag, { id }, this.all(el.children));
  }

  private contents(el: HElement): HElement {
    return h('nav', { 'aria-label': 'Contents' }, [
      h(
        'ul',
        { class: 'plain' },
        elementsOf(el).map((entry) => {
          const parts = entry.children.filter(
            (c) =>
              !isElement(c) || !(has(c, 'toc-leaders') || has(c, 'toc-page'))
          );
          const text = parts.map(plainText).join('');
          const to = this.headings.find((x) => x.text === text);
          const inner = parts.flatMap((c) =>
            isElement(c) && has(c, 'toc-num')
              ? [`${plainText(c)} `]
              : this.node(c)
          );
          return h(
            'li',
            {},
            to ? [h('a', { href: `#${to.id}` }, inner)] : inner
          );
        })
      ),
    ]);
  }

  private mark(el: HElement): HChild[] {
    const label = plainText(el);
    if (!this.linked) return [label];
    const n = ++this.marks;
    return [
      h(
        'a',
        {
          id: `ref-${n}`,
          href: `#note-${n}`,
          role: 'doc-noteref',
          'aria-label': `Footnote ${label}`,
        },
        [label]
      ),
    ];
  }

  private note(p: HElement, n: number): HElement {
    if (!this.linked) return h('p', {}, this.all(p.children));
    const [mark, ...rest] = p.children;
    return h('p', { id: `note-${n}` }, [
      h(
        'a',
        {
          href: `#ref-${n}`,
          'aria-label': `Back to footnote ${n} in the text`,
        },
        [plainText(mark)]
      ),
      ' ',
      ...this.all(rest),
    ]);
  }

  private list(el: HElement): HElement {
    const items = elementsOf(el);
    const isLabel = (c: HChild): c is HElement =>
      isElement(c) && has(c, 'item-label');
    const labelOf = (li: HElement) =>
      elementsOf(li)[0]?.children.find(isLabel) ?? null;
    const content = (li: HElement, withLabel: boolean) =>
      elementsOf(li).flatMap((c, i) => {
        const label = i === 0 && c.children.find(isLabel);
        if (!label) return this.node(c);
        const rest = this.all(c.children.filter((x) => x !== label));
        return [
          h(
            'p',
            {},
            withLabel ? [...this.all(label.children), ' ', ...rest] : rest
          ),
        ];
      });
    if (has(el, 'description'))
      return h(
        'dl',
        {},
        items.flatMap((li) => [
          h('dt', {}, this.all(labelOf(li)?.children ?? [])),
          h('dd', {}, content(li, false)),
        ])
      );
    const labels = items.map((li) => {
      const label = labelOf(li);
      return label ? plainText(label) : '';
    });
    const usual = has(el, 'enumerate') && numbering(labels);
    if (usual)
      return h(
        'ol',
        usual,
        items.map((li) => h('li', {}, content(li, false)))
      );
    const bullets = labels.every((l) => ['•', '–', '∗', '·'].includes(l));
    return h(
      'ul',
      bullets ? {} : { class: 'plain' },
      items.map((li) => h('li', {}, content(li, !bullets)))
    );
  }

  /** A caption belongs to a figure only as its first or last child. */
  private figure(el: HElement): HElement {
    const parts = this.all(el.children);
    const isCaption = (c: HChild) => isElement(c) && c.tag === 'figcaption';
    const captions = parts.filter(isCaption) as HElement[];
    const rest = parts.filter((c) => !isCaption(c));
    if (!captions.length) return h('figure', {}, rest);
    const caption = h(
      'figcaption',
      {},
      captions.flatMap((c, i) => (i ? [h('br'), ...c.children] : c.children))
    );
    return h(
      'figure',
      {},
      isCaption(parts[0]) ? [caption, ...rest] : [...rest, caption]
    );
  }

  private display(el: HElement): HElement {
    return h(
      'div',
      {},
      elementsOf(el).map((row) => {
        const number = elementsOf(row).find((c) => has(c, 'eqno'));
        const cells = elementsOf(row).filter((c) => c !== number);
        return h('div', { class: 'eq' }, [
          h('span', { class: 'row' }, this.all(cells)),
          ...(number ? [h('span', {}, [plainText(number)])] : []),
        ]);
      })
    );
  }

  private line(el: HElement): HElement {
    const depth = /--alg-depth: (\d+)/.exec(el.attrs.style ?? '')?.[1] ?? '0';
    return h(
      'p',
      { style: `margin-left: ${Number(depth) * 1.5}em` },
      elementsOf(el).flatMap((c) => [...this.node(c), ' '])
    );
  }

  private table(el: HElement): HElement {
    const rows = rowsOf(el);
    const header = headerRows(rows);
    const content = rows.filter((r) => !isDrawing(r));
    const span = (td: HElement) => Number(td.attrs.colspan ?? 1);
    /** The columns that only draw or space, and so aren't columns here. */
    const skip = new Set<number>();
    for (const row of content) {
      let at = 0;
      for (const td of elementsOf(row)) {
        if (isDrawing(td) || has(td, 'sep')) skip.add(at);
        at += span(td);
      }
    }
    const made = content.map((row, i) => {
      const cells: HElement[] = [];
      let at = 0;
      for (const td of elementsOf(row)) {
        const from = at;
        at += span(td);
        if (isDrawing(td)) continue;
        // @{…}: text between two columns goes with the one before it.
        if (has(td, 'sep')) {
          cells.at(-1)?.children.push(...this.all(td.children));
          continue;
        }
        let wide = 0;
        for (let c = from; c < at; c++) if (!skip.has(c)) wide++;
        const align = ['c', 'r'].find((a) => has(td, a));
        const isHeader = i < header && plainText(td).trim() !== '';
        cells.push(
          h(
            isHeader ? 'th' : 'td',
            {
              ...(isHeader ? { scope: wide > 1 ? 'colgroup' : 'col' } : {}),
              ...(align ? { class: align } : {}),
              ...(wide > 1 ? { colspan: String(wide) } : {}),
            },
            this.all(td.children)
          )
        );
      }
      return h('tr', {}, cells);
    });
    return h('table', {}, [
      ...(header ? [h('thead', {}, made.slice(0, header))] : []),
      h('tbody', {}, made.slice(header)),
    ]);
  }
}

export function accessibleHtml(input: HtmlInput): string {
  const page = new Page(input.tree, input.images);
  const main = h('main', {}, page.all(input.tree.children));
  return `<!doctype html>
<html lang="${escape(input.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${escape(input.title)}</title>
<style>${CSS}</style>
</head>
<body>
${write(main)}
</body>
</html>
`;
}
