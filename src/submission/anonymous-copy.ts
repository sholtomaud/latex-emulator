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
  const once = new Set<string>();
  walk(root.children, (n) => {
    if (
      n.kind === 'environment' &&
      /^(IEEEbiography|(acks|acknowledge?ments)$)/.test(n.name)
    )
      cuts.push(line(source, n));
    if (n.kind !== 'command') return;
    // ICML's style stops at an author without an affiliation.
    if (Object.hasOwn(ICML, n.name)) {
      cuts.push(
        once.has(n.name)
          ? line(source, n)
          : { ...n.range, text: `\\${n.name}${ICML[n.name]}` }
      );
      once.add(n.name);
    } else if (n.name === 'author') {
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
    if (
      n.name === 'renewcommand' &&
      /\\shortauthors\b/.test(source.slice(n.range.start, n.range.end))
    )
      cuts.push(line(source, n));
    if (WHO.has(n.name)) cuts.push(line(source, n));
  });

  const thanks = outline(source).sections.find((s) =>
    /^acknowledge?ments?\b/i.test(s.title)
  );
  // acmart's acks environment is gone already.
  if (thanks && !source.startsWith('\\begin', thanks.range.start)) {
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
  // Not what is inside a longer one: the \email in llncs's \institute.
  const outer = cuts.filter(
    (c) => !cuts.some((o) => o !== c && o.start <= c.start && c.end <= o.end)
  );
  for (const c of outer.sort((a, b) => b.start - a.start))
    out = out.slice(0, c.start) + c.text + out.slice(c.end);
  return out;
}

const NOTES = new Set(['thanks', 'tnoteref', 'titlenote']);
const ICML: Record<string, string> = {
  icmlauthor: '{Anonymous Authors}{anon}',
  icmlaffiliation: '{anon}{Anonymous Institution}',
  icmlcorrespondingauthor: '{Anonymous Authors}{anonymous}',
};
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
  'email',
  'orcid',
  'authornote',
  'authornotemark',
  'authorsaddresses',
  'titlenote',
  'altaffiliation',
  'homepage',
  'collaboration',
  'authorsnames',
  'authorsaffiliations',
  'leftheader',
  'course',
  'professor',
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
