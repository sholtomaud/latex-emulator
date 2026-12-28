import type { CommandNode, EnvironmentNode, Node } from '../latex/ast/nodes.ts';
import { analyzeDocument } from '../latex/document/structure.ts';
import { parse } from '../latex/parser/parser.ts';
import { walk } from '../render/bibliography.ts';
import { headingLevels, outline } from './outline.ts';

/**
 * The paper without what names its authors (ADR 0048): the title page's
 * names, addresses and notes, and the acknowledgements. The rest is for the
 * report to point at (anonymity.ts), since only the author can reword it.
 * Pure.
 */
export function anonymousCopy(source: string): string {
  const cuts: { start: number; end: number; text: string }[] = [];
  const { root } = parse(source);
  let named = false;
  walk(root.children, (n) => {
    if (n.kind === 'environment' && n.name.startsWith('IEEEbiography'))
      cuts.push(line(source, n));
    if (n.kind !== 'command') return;
    if (n.name === 'author') {
      cuts.push(
        named
          ? line(source, n)
          : { ...n.range, text: '\\author{Anonymous Authors}' }
      );
      named = true;
    } else if (n.name === 'title')
      for (const c of n.args.flatMap((a) => a.children))
        if (c.kind === 'command' && NOTES.has(c.name))
          cuts.push({ ...c.range, text: '' });
    if (WHO.has(n.name)) cuts.push(line(source, n));
  });

  const thanks = outline(source).sections.find((s) =>
    /^acknowledge?ments?\b/i.test(s.title)
  );
  if (thanks) {
    const body = siblings(analyzeDocument(root).body, thanks.range.start);
    const at = body.findIndex((n) => n.range.start === thanks.range.start);
    const next = body
      .slice(at + 1)
      .find((n) => ends(n, thanks.level, body) || BIBLIOGRAPHY.has(nameOf(n)));
    const last = body.at(-1)!.range.end;
    cuts.push({
      start: thanks.range.start,
      end: next ? next.range.start : last,
      text: '',
    });
  }
  let out = source;
  for (const c of cuts.sort((a, b) => b.start - a.start))
    out = out.slice(0, c.start) + c.text + out.slice(c.end);
  return out;
}

const NOTES = new Set(['thanks', 'tnoteref']);
const WHO = new Set([
  'address',
  'affiliation',
  'affil',
  'ead',
  'cortext',
  'fntext',
  'tnotetext',
  'institute',
  'authorrunning',
  'tocauthor',
  'markboth',
]);
const BIBLIOGRAPHY = new Set([
  'bibliographystyle',
  'bibliography',
  'thebibliography',
  'appendix',
  'appendices',
]);

const nameOf = (n: Node) =>
  n.kind === 'command' || n.kind === 'environment' ? n.name : '';

/** The nodes beside the one that starts here, in llncs's credits or not. */
function siblings(body: Node[], start: number): Node[] {
  const credits = body.find(
    (n) =>
      n.kind === 'environment' &&
      n.name === 'credits' &&
      n.range.start < start &&
      start < n.range.end
  );
  return credits?.kind === 'environment' ? credits.children : body;
}

/** A heading that ends a section of this level. */
function ends(n: Node, level: number, body: Node[]): boolean {
  const own = headingLevels(body)[nameOf(n)];
  return own !== undefined && own <= level;
}

/** The command, with its line break when it is all there is on the line. */
function line(source: string, n: CommandNode | EnvironmentNode) {
  const { start, end } = n.range;
  const alone = /(^|\n)$/.test(source.slice(0, start)) && source[end] === '\n';
  return { start, end: alone ? end + 1 : end, text: '' };
}
