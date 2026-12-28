import type { Node } from '../latex/ast/nodes.ts';
import { analyzeDocument } from '../latex/document/structure.ts';
import { parse } from '../latex/parser/parser.ts';
import type { Range } from '../latex/source.ts';
import { walk } from '../render/bibliography.ts';
import { number } from './finding.ts';
import type { Finding, Severity } from './finding.ts';
import { statedLimits } from './limits.ts';
import type { Limits } from './limits.ts';
import { outline, sectionEnd } from './outline.ts';
import type { DocSection } from './outline.ts';
import type { Measured, MeasuredHeading, SectionRule } from './pack.ts';
import { characters, countWords, textOf } from './text.ts';

/**
 * The sections a venue asks for (ADR 0047) and how long each may be
 * (ADR 0049): in words and characters from the source, in pages and lines
 * from the layout, and by the limits the author wrote under a heading.
 * Pure.
 */
export function sectionFindings(
  rules: SectionRule[],
  source: string,
  measured?: Measured
): Finding[] {
  const found: Finding[] = [];
  const add = (
    severity: Severity,
    code: string,
    message: string,
    range?: Range,
    fix?: Finding['fix']
  ) =>
    found.push({
      severity,
      code: `pack/${code}`,
      message,
      ...(range ? { range } : {}),
      ...(fix ? { fix } : {}),
    });
  const { sections } = outline(source);
  const environments = new Set(
    analyzeDocument(parse(source).root).body.flatMap((n) =>
      n.kind === 'environment' ? [n.name] : []
    )
  );
  const laidOut = matchHeadings(sections, measured?.headings ?? []);

  const checkLength = (
    section: DocSection,
    limits: Limits & { maxSentences?: number },
    references = false
  ) => {
    const text = textOf(section.nodes);
    const limit = (n: number, max: number | undefined, unit: string) => {
      if (max !== undefined && n > max)
        add(
          'error',
          'long-section',
          `“${section.title}” is ${number(n)} ${unit}; it can be at most ${number(max)}.`,
          section.range
        );
    };
    limit(countWords(text), limits.maxWords, 'words');
    limit(characters(text), limits.maxCharacters, 'characters with spaces');
    limit(sentences(text), limits.maxSentences, 'sentences');
    const heading = laidOut.get(section);
    if (!heading) return;
    limit(heading.lines, limits.maxLines, 'lines');
    if (limits.maxPages === undefined) return;
    const next = sections[sections.indexOf(section) + 1];
    const last =
      references && next?.title === 'References' ? laidOut.get(next) : null;
    const pages = (last ?? heading).end - heading.start;
    const max = limits.maxPages;
    if (pages > max + 0.005)
      add(
        'error',
        'long-section',
        // Never "7.0 pages; it can be at most 7".
        `“${section.title}” is ${pages.toFixed(pages - max < 0.05 ? 2 : 1)} pages; it can be at most ${max}.`,
        section.range
      );
    else
      add(
        'info',
        'section-pages',
        `“${section.title}” is ${pages.toFixed(1)} pages, and ${max} ${max === 1 ? 'is' : 'are'} allowed.`,
        section.range
      );
  };

  const checked = new Set<DocSection>();
  const unlimited: DocSection[] = [];
  for (const rule of rules) {
    const parent = rule.within
      ? sections.find((s) => rule.within!.test(s.title))
      : undefined;
    // What a missing section should hold is moot until it is there.
    if (rule.within && !parent) continue;
    const section = sections.find(
      (s) =>
        rule.match.test(s.title) &&
        (!parent || (s !== parent && inside(s, parent)))
    );
    if (!section) {
      if (rule.env && environments.has(rule.env)) continue;
      add(
        rule.missing,
        'section',
        `There is no “${rule.name}” ${parent ? `in “${parent.title}”` : 'section'}. ${rule.why}`,
        undefined,
        rule.text === undefined
          ? undefined
          : {
              title: 'Add it',
              edit: parent
                ? within(parent, `\\subsection*{${rule.name}}\n${rule.text}`)
                : insertion(
                    source,
                    sections,
                    `\\section*{${rule.name}}\n${rule.text}\n\n`
                  ),
            }
      );
      continue;
    }
    if (!textOf(section.nodes)) {
      add(
        rule.missing,
        'empty-section',
        `“${section.title}” is empty. ${rule.why}`,
        section.range
      );
      continue;
    }
    checked.add(section);
    const stated = statedLimits(source, section.range.end);
    if (rule.ownLimit && !stated) unlimited.push(section);
    checkLength(section, { ...rule, ...stated }, rule.references);
    const link = rule.noLinks && firstLink(section.nodes);
    if (link)
      add(
        'error',
        'links',
        `“${section.title}” has a web address. ${rule.noLinks}`,
        link
      );
  }
  for (const section of sections) {
    const stated =
      !checked.has(section) && statedLimits(source, section.range.end);
    if (stated) checkLength(section, stated);
  }
  if (unlimited.length)
    add(
      'info',
      'no-limit',
      `The limit is set call by call for ${unlimited.map((s) => `“${s.title}”`).join(', ')}. Write each one under its heading, as in “% limit: 500 words”, and this report will check it.`,
      unlimited[0].range
    );
  if (measured?.footnotes && rules.some((r) => r.maxPages))
    add(
      'warning',
      'footnotes',
      'This app prints footnotes together at the end of the document, so they fall outside the part they belong to and its page count. Move them into the text.'
    );
  return found;
}

const inside = (s: DocSection, parent: DocSection) =>
  s.level > parent.level &&
  s.range.start > parent.range.start &&
  s.range.start < sectionEnd(parent) + 1;

/** Inside a section, after what it holds. */
const within = (parent: DocSection, text: string) => {
  const at = sectionEnd(parent);
  return { start: at, end: at, text: `\n\n${text}` };
};

/** Before the references and any appendix, or at the end of the document. */
function insertion(source: string, sections: DocSection[], text: string) {
  const { root } = parse(source);
  let at = sections.find((s) => s.title === 'References')?.range.start;
  const style = /\\bibliographystyle\s*\{[^}]*\}\s*$/.exec(
    source.slice(0, at ?? 0)
  );
  if (style) at = style.index;
  const doc = root.children.find(
    (n) => n.kind === 'environment' && n.name === 'document'
  );
  at ??= doc ? doc.range.end - '\\end{document}'.length : source.length;
  const newline = at > 0 && source[at - 1] !== '\n' ? '\n\n' : '';
  return { start: at, end: at, text: newline + text };
}

const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const sentences = (text: string) =>
  [...segmenter.segment(text)].filter((s) => /\p{L}/u.test(s.segment)).length;

const ADDRESS = /\b(https?:\/\/|www\.)\S/i;

function firstLink(nodes: Node[]): Range | undefined {
  let range: Range | undefined;
  walk(nodes, (n) => {
    if (range) return;
    if (
      (n.kind === 'command' && (n.name === 'url' || n.name === 'href')) ||
      (n.kind === 'text' && ADDRESS.test(n.value))
    )
      range = n.range;
  });
  return range;
}

/** The headings as laid out, found by level, title and order. */
function matchHeadings(
  sections: DocSection[],
  headings: MeasuredHeading[]
): Map<DocSection, MeasuredHeading> {
  const key = (level: number, title: string) =>
    `${level} ${title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')}`;
  const left = [...headings];
  const out = new Map<DocSection, MeasuredHeading>();
  for (const s of sections) {
    const at = left.findIndex(
      (h) => key(h.level, h.title) === key(s.level, s.title)
    );
    if (at >= 0) out.set(s, left.splice(at, 1)[0]);
  }
  return out;
}
