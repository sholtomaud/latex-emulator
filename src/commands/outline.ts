/**
 * The document as an agent reads it (ADR 0053): a tree of sections and the
 * blocks in them, each with an id to name it by later, a revision that
 * says whether it has changed since, and its source range.
 *
 * Ids come from the content, so nothing has to be remembered between
 * calls and edits elsewhere never move one: `label:<name>` for anything
 * with a \label, `section:<title>` for other headings, and for the rest
 * its kind and a hash of its text, which stops matching once the text
 * changes. Pure.
 */
import { parse } from '../latex/parser/parser.ts';
import { analyzeDocument, plainText } from '../latex/document/structure.ts';
import { keyText } from '../latex/ast/to-latex.ts';
import { walkAll } from '../latex/lint/walk.ts';
import type { EnvironmentNode, Node, RootNode } from '../latex/ast/nodes.ts';
import { citeKeyRanges } from '../references/cite-check.ts';
import { asciiFold } from '../references/keys.ts';

export type NodeKind =
  | 'section'
  | 'abstract'
  | 'paragraph'
  | 'equation'
  | 'figure'
  | 'table'
  | 'algorithm'
  | 'list'
  | 'code'
  | 'bibliography'
  | 'environment';

export interface OutlineNode {
  id: string;
  /** Changes whenever its text does. */
  rev: string;
  kind: NodeKind;
  /** A heading, or a caption, as plain text. */
  title?: string;
  /** A section's number, as printed; none for a starred one. */
  number?: string;
  /** 1 for \section (or \chapter, where there are any), 2 for the next… */
  level?: number;
  /** For kind 'environment': which. */
  environment?: string;
  /** First and last line, from 1. */
  lines: [number, number];
  /** UTF-16 offsets in the source. */
  start: number;
  end: number;
  /** What a section holds. */
  children?: OutlineNode[];
}

export interface Outline {
  title: string;
  class: string;
  packages: string[];
  nodes: OutlineNode[];
  root: RootNode;
}

const LEVELS: Record<string, number> = {
  chapter: 0,
  section: 1,
  subsection: 2,
  subsubsection: 3,
};
const LISTS = new Set(['itemize', 'enumerate', 'description']);
const FLOATS: Record<string, NodeKind> = {
  figure: 'figure',
  table: 'table',
  algorithm: 'algorithm',
  abstract: 'abstract',
  thebibliography: 'bibliography',
};
const REFERS = new Set(['ref', 'eqref', 'pageref']);

/** A short fingerprint of a text (cyrb53, base 36): for noticing changes, not security. */
export function revOf(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
const slug = (title: string) =>
  asciiFold(title)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '') || 'untitled';

const argument = (n: Node): Node[] =>
  n.kind === 'command' ? (n.args.find((a) => !a.optional)?.children ?? []) : [];

/** The first command called `name` anywhere in these nodes. */
function findCommand(nodes: Node[], name: string): Node | null {
  for (const n of nodes) {
    if (n.kind === 'command' && n.name === name) return n;
    const inside = 'children' in n ? findCommand(n.children, name) : null;
    if (inside) return inside;
  }
  return null;
}

/** Commands on their own between paragraphs, not part of one. */
const APART = new Set(
  (
    'maketitle tableofcontents title author date newpage clearpage ' +
    'bibliography bibliographystyle vspace setlength'
  ).split(' ')
);

/** Something to read: words, mathematics or a citation, not only commands. */
const isProse = (nodes: Node[]): boolean =>
  nodes.some(
    (n) =>
      (n.kind === 'text' && /[\p{L}\p{N}]/u.test(n.value)) ||
      n.kind === 'math' ||
      n.kind === 'verb' ||
      (n.kind === 'group' && isProse(n.children)) ||
      (n.kind === 'command' &&
        n.name !== 'label' &&
        !APART.has(n.name) &&
        n.args.some((a) => !a.optional && isProse(a.children)))
  );

function kindOf(e: EnvironmentNode): NodeKind {
  if (e.mathMode) return 'equation';
  if (LISTS.has(e.name)) return 'list';
  return FLOATS[e.name.replace(/\*$/, '')] ?? 'environment';
}

export function buildOutline(source: string): Outline {
  const { root } = parse(source);
  const structure = analyzeDocument(root);
  const starts = [0];
  for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1))
    starts.push(i + 1);
  const lineAt = (offset: number) => {
    let low = 0;
    let high = starts.length;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (starts[mid] <= offset) low = mid;
      else high = mid;
    }
    return low + 1;
  };
  const used = new Map<string, number>();
  const unique = (id: string) => {
    const n = (used.get(id) ?? 0) + 1;
    used.set(id, n);
    return n > 1 ? `${id}~${n}` : id;
  };

  const nodes: OutlineNode[] = [];
  /** The sections open here, outermost first. */
  const open: { node: OutlineNode; until: number }[] = [];
  const counters = [0, 0, 0, 0];
  const shift = structure.body.some(
    (n) => n.kind === 'command' && n.name === 'chapter'
  )
    ? 1
    : 0;
  let last = 0;
  let headingLabel: Node | null = null;

  const add = (node: OutlineNode) =>
    (open.at(-1)?.node.children ?? nodes).push(node);
  const place = (start: number, end: number) => ({
    lines: [lineAt(start), lineAt(Math.max(start, end - 1))] as [
      number,
      number,
    ],
    start,
    end,
  });
  const block = (
    kind: NodeKind,
    start: number,
    end: number,
    label: string,
    extra: Partial<OutlineNode> = {}
  ) => {
    last = end;
    const rev = revOf(source.slice(start, end));
    add({
      id: unique(label ? `label:${label}` : `${kind}:${rev}`),
      rev,
      kind,
      ...extra,
      ...place(start, end),
    });
  };
  /** A section ends with the last thing in it. */
  const close = (level: number) => {
    while (open.length && open.at(-1)!.node.level! >= level) {
      const { node, until } = open.pop()!;
      const end = Math.max(until, last);
      Object.assign(node, place(node.start, end), {
        rev: revOf(source.slice(node.start, end)),
      });
    }
  };

  let run: Node[] = [];
  const flush = () => {
    const solid = (n: Node) =>
      n.kind !== 'space' &&
      n.kind !== 'comment' &&
      !(n.kind === 'command' && APART.has(n.name));
    const from = run.findIndex(solid);
    const to = run.findLastIndex(solid);
    const text = run.slice(from, to + 1);
    run = [];
    if (from < 0) return;
    if (isProse(text))
      block(
        'paragraph',
        text[0].range.start,
        text.at(-1)!.range.end,
        labelOf(text)
      );
    else last = Math.max(last, text.at(-1)!.range.end);
  };
  const labelOf = (inside: Node[]) => {
    const l = findCommand(inside, 'label');
    return l ? keyText(argument(l)).trim() : '';
  };

  const visit = (list: Node[]) => {
    for (const [i, n] of list.entries()) {
      // A \label straight after a heading is the heading's.
      if (n === headingLabel) continue;
      if (n.kind === 'parbreak') flush();
      else if (n.kind === 'command' && Object.hasOwn(LEVELS, n.name)) {
        flush();
        const level = LEVELS[n.name] + shift;
        close(level);
        const title = tidy(plainText(argument(n)));
        const next = list.slice(i + 1).find((x) => x.kind !== 'space');
        const labelled = next?.kind === 'command' && next.name === 'label';
        const label = labelled ? labelOf([next]) : labelOf(argument(n));
        if (labelled) headingLabel = next;
        if (!n.star) {
          counters[level - 1]++;
          counters.fill(0, level);
        }
        const node: OutlineNode = {
          id: unique(label ? `label:${label}` : `section:${slug(title)}`),
          rev: '',
          kind: 'section',
          title,
          ...(n.star ? {} : { number: counters.slice(0, level).join('.') }),
          level,
          ...place(n.range.start, n.range.end),
          children: [],
        };
        add(node);
        last = n.range.end;
        open.push({ node, until: (labelled ? next : n).range.end });
      } else if (n.kind === 'environment' && n.name === 'frontmatter') {
        flush();
        visit(n.children);
        flush();
      } else if (n.kind === 'environment') {
        flush();
        const caption = findCommand(n.children, 'caption');
        const kind = kindOf(n);
        block(kind, n.range.start, n.range.end, labelOf(n.children), {
          ...(caption ? { title: tidy(plainText(argument(caption))) } : {}),
          ...(kind === 'environment' ? { environment: n.name } : {}),
        });
      } else if (n.kind === 'math' && n.display) {
        flush();
        block('equation', n.range.start, n.range.end, labelOf(n.children));
      } else if (n.kind === 'verbatim') {
        flush();
        block('code', n.range.start, n.range.end, '');
      } else run.push(n);
    }
  };
  visit(structure.body);
  flush();
  close(1);
  return {
    title: tidy(plainText(structure.metadata.title ?? [])),
    class: structure.documentClass?.name ?? '',
    packages: structure.packages,
    nodes,
    root,
  };
}

/** The node with this id and the section it is in. */
function locate(
  nodes: OutlineNode[],
  id: string,
  section?: OutlineNode
): { node: OutlineNode; section?: OutlineNode } | null {
  for (const node of nodes) {
    if (node.id === id) return { node, section };
    const inside = node.children && locate(node.children, id, node);
    if (inside) return inside;
  }
  return null;
}

export const findNode = (o: Outline, id: string): OutlineNode | null =>
  locate(o.nodes, id)?.node ?? null;

export interface NodeDetail extends Omit<OutlineNode, 'children'> {
  text: string;
  /** The section it is in. */
  section?: string;
  /** Citation keys, labels made, and labels referred to, in it. */
  cites: string[];
  labels: string[];
  refers_to: string[];
  /** What a section holds, by its first words. */
  parts?: { id: string; kind: NodeKind; title?: string; excerpt: string }[];
}

const EXCERPT = 100;
export const excerpt = (text: string, max = EXCERPT) => {
  const t = tidy(text);
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
};

export function nodeDetail(
  source: string,
  o: Outline,
  id: string
): NodeDetail | null {
  const found = locate(o.nodes, id);
  if (!found) return null;
  const { children, ...node } = found.node;
  const text = source.slice(node.start, node.end);
  const labels = new Set<string>();
  const refers = new Set<string>();
  walkAll(o.root, (n) => {
    if (n.kind !== 'command') return;
    if (n.range.start < node.start || n.range.end > node.end) return;
    const to = n.name === 'label' ? labels : REFERS.has(n.name) ? refers : null;
    to?.add(keyText(argument(n)).trim());
  });
  return {
    ...node,
    text,
    ...(found.section ? { section: found.section.id } : {}),
    cites: [...new Set(citeKeyRanges(text).map((c) => c.key))],
    labels: [...labels],
    refers_to: [...refers],
    ...(children
      ? {
          parts: children.map((c) => ({
            id: c.id,
            kind: c.kind,
            ...(c.title ? { title: c.title } : {}),
            excerpt: excerpt(source.slice(c.start, c.end)),
          })),
        }
      : {}),
  };
}
