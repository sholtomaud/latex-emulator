import type { Node } from '../latex/ast/nodes.ts';
import { keyText } from '../latex/ast/to-latex.ts';
import { flatDocument } from '../latex/lint/flat-text.ts';
import { parse } from '../latex/parser/parser.ts';
import type { Range } from '../latex/source.ts';
import { walk } from '../render/bibliography.ts';
import type { Finding } from './finding.ts';
import { frontMatter, outline } from './outline.ts';

/**
 * What would tell a reviewer who wrote a paper that is reviewed without
 * names (ADR 0047). Only what reaches the PDF: comments don't. Pure.
 */

/** How the venue's style file treats the title page. */
export interface NameHiding {
  /** The document loads it, and it prints no names by default. */
  hides: boolean;
  /** The options and commands that print them after all. */
  reveals: string[];
}

const OWN_WORK =
  /\b(?:our|my) (?:own )?(?:previous|earlier|prior|past|recent) (?:work|paper|study|studies|article|results|papers)\b|\bwe (?:have )?(?:previously|earlier) (?:showed|shown|proposed|reported|introduced|published|presented|described|developed|found)\b/gi;
/** "grant DP200100123", "award no. 12-345": a word, then a number. */
const GRANT =
  /\b(?:grant|award|contract)s?(?: (?:agreement|number|numbers|no\.?|nos\.?|#))* [A-Z]*[-/A-Z0-9]*\d{3,}[-/A-Z0-9]*/gi;
/** Places whose addresses name a person or their group. */
const PERSONAL =
  /^https?:\/\/(?:www\.)?(?:(?:github|gitlab|bitbucket)\.(?:com|org)\/|huggingface\.co\/|[\w-]+\.github\.io|sites\.google\.com\/|orcid\.org\/)/i;

export function anonymityFindings(
  source: string,
  style?: NameHiding
): Finding[] {
  const found: Finding[] = [];
  const add = (
    severity: Finding['severity'],
    code: string,
    message: string,
    range?: Range
  ) =>
    found.push({
      severity,
      code: `anonymous/${code}`,
      message,
      ...(range ? { range } : {}),
    });
  const { root } = parse(source);
  const front = frontMatter(source);
  const names = front.authors.filter((a) => !/\banonymous\b/i.test(a));

  const revealed = style?.hides
    ? revealing(root.children, style.reveals)
    : null;
  if (revealed)
    add(
      'error',
      'style-option',
      `“${revealed.name}” makes the style print the authors’ names. Take it out until the paper is accepted.`,
      revealed.range
    );
  else if (names.length && !style?.hides)
    add(
      'error',
      'authors',
      `The title page names ${names.length === 1 ? 'the author' : 'the authors'} (${names.join(', ')}). Reviewers must not see that.`,
      front.authorRanges[0]
    );

  const { sections } = outline(source);
  const thanks = sections.find((s) => /^acknowledge?ments?\b/i.test(s.title));
  if (thanks)
    add(
      'error',
      'acknowledgements',
      'The acknowledgements say who helped and who paid. Leave them out until the paper is accepted.',
      thanks.range
    );

  // The text, without the title page, where the names are expected.
  const title = [front.titleRange, ...front.authorRanges].filter((r) => !!r);
  const inTitle = (r: Range) =>
    title.some((t) => r.start >= t.start && r.end <= t.end);
  const surnames = [
    ...new Set(names.map((n) => n.split(/\s+/).at(-1)!)),
  ].filter((n) => n.length > 2);
  const mentioned = new Set<string>();
  for (const run of flatDocument(root)) {
    const each = (re: RegExp, report: (text: string, range: Range) => void) => {
      for (const m of run.text.matchAll(re)) {
        const range = run.range(m.index, m.index + m[0].length);
        if (!inTitle(range)) report(m[0], range);
      }
    };
    each(OWN_WORK, (text, range) =>
      add(
        'warning',
        'own-work',
        `“${text}” says the work cited is yours. Write about it as someone else’s: “Lovelace (1843) showed…”.`,
        range
      )
    );
    each(GRANT, (text, range) =>
      add(
        'warning',
        'grant',
        `“${text}” can be looked up to find the authors.`,
        range
      )
    );
    for (const name of surnames)
      each(wordPattern(name), (_text, range) => {
        if (mentioned.has(name)) return;
        mentioned.add(name);
        add(
          'warning',
          'name',
          `The text mentions “${name}”, an author’s name. That is fine only if it reads as someone else’s work.`,
          range
        );
      });
  }

  walk(root.children, (n) => {
    if (n.kind !== 'command' || (n.name !== 'url' && n.name !== 'href')) return;
    const url = keyText(n.args.find((a) => !a.optional)?.children ?? []);
    if (PERSONAL.test(url.trim()))
      add(
        'warning',
        'link',
        `${url.trim()} may show whose it is. Link to an anonymous copy, or send the files with the submission.`,
        n.range
      );
  });
  return found;
}

const wordPattern = (word: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
    'gu'
  );

/** The option or command that makes the venue's style print names. */
function revealing(
  nodes: Node[],
  reveals: string[]
): { name: string; range: Range } | null {
  let hit: { name: string; range: Range } | null = null;
  walk(nodes, (n) => {
    if (hit || n.kind !== 'command') return;
    if (reveals.includes(n.name)) hit = { name: `\\${n.name}`, range: n.range };
    if (n.name !== 'usepackage') return;
    const options = keyText(n.args.find((a) => a.optional)?.children ?? [])
      .split(',')
      .map((o) => o.trim());
    const option = options.find((o) => reveals.includes(o));
    if (option) hit = { name: option, range: n.range };
  });
  return hit;
}
