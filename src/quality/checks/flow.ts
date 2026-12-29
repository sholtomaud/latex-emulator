/**
 * The narrative and flow checker (#60, ADR 0063). Flow reads a section at a
 * time: each paragraph's point becomes a line of the reverse outline. Story
 * then checks the paper as a whole from that outline: what it promises,
 * asks and defines, against what it delivers.
 */
import { paragraphs } from '../../assistant/review/paragraphs.ts';
import type { Paragraph } from '../../assistant/review/paragraphs.ts';
import type { Range } from '../../latex/source.ts';
import type { ModelCheck, ModelTask } from '../model-checks.ts';
import { documentParts } from '../parts.ts';
import type { Part } from '../parts.ts';
import { valuesOf } from '../readings.ts';
import type { Reading } from '../readings.ts';
import { clip } from './suspects.ts';

/** What one paragraph says, as the model reads it. */
export interface Point {
  /** How the paragraph begins, to find it again. */
  opening: string;
  point: string;
  /** Terms it says the meaning of, and terms it uses without doing so. */
  defines: string[];
  uses: string[];
}

/** Sent together, at most: a long section goes in parts. */
const MAX_PARAGRAPHS = 12;
const MAX_LENGTH = 12_000;
const MAX_TERMS = 6;
const MAX_POINT = 200;

/** A long section in parts, each of whole paragraphs that follow each other. */
export function sectionTasks(source: string): { part: Part; range: Range }[] {
  return documentParts(source).flatMap((part) => {
    const groups: Paragraph[][] = [];
    for (const p of part.paragraphs) {
      const last = groups.at(-1);
      if (
        last &&
        last.length < MAX_PARAGRAPHS &&
        p.end - last[0].start <= MAX_LENGTH
      )
        last.push(p);
      else groups.push([p]);
    }
    return groups.map((g) => ({
      part,
      range: { start: g[0].start, end: g.at(-1)!.end },
    }));
  });
}

/** The paragraphs of a section task, numbered as the model gets them. */
export const numbered = (text: string) =>
  paragraphs(text)
    .map((p, i) => `<paragraph n="${i + 1}">\n${p.text}\n</paragraph>`)
    .join('\n\n');

const attribute = (s: string) => s.replace(/[<>"&]/g, '');
const line = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const terms = (v: unknown) =>
  (Array.isArray(v) ? v : [])
    .map((t) => line(t, 60))
    .filter(Boolean)
    .slice(0, MAX_TERMS);

/** The points of the paragraphs that were sent, in their order. */
export function parsePoints(value: unknown, { text }: ModelTask) {
  if (!Array.isArray(value)) return null;
  const points = new Map<unknown, Record<string, unknown>>(
    value
      .filter((v) => typeof v === 'object' && v)
      .map((v: Record<string, unknown>) => [v.n, v])
  );
  const out = paragraphs(text).flatMap((p, i): Point[] => {
    const got = points.get(i + 1);
    const point = line(got?.point, MAX_POINT);
    return point
      ? [
          {
            opening: p.text.slice(0, 80),
            point,
            defines: terms(got?.defines),
            uses: terms(got?.uses),
          },
        ]
      : [];
  });
  return out.length ? out : null;
}

export const flow: ModelCheck = {
  id: 'flow',
  name: 'Flow',
  about:
    'One idea to a paragraph, sections that follow on, and whether the paper keeps its promises',
  instructions: `You check how one section of an academic paper flows for a reader who hasn't read it before. You get its paragraphs, numbered, and the end of what comes before it. First give the point of each paragraph, then report only what would make that reader lose the thread:

- A paragraph with more than one topic, or whose topic can't be told from its first two sentences. Quote where the second topic starts, or the first sentence.
- A paragraph that doesn't follow from the one before it, when no word or heading tells the reader why it comes now. Quote its first words.
- A section that starts without saying what it is for, when its heading doesn't make that plain.
- One thing called by two names, or one name used for two things.
- Leave the wording, the grammar and the truth of the claims alone. Say in the problem what the author could do, and give no replacement.`,
  reading: {
    field: 'points',
    shape:
      '[{"n": 1, "point": "...", "defines": ["..."], "uses": ["..."]}, ...]',
    rules: `one for every paragraph, in order. n: its number. point: what it tells the reader, in your own plain words, at most 20 of them; if it has two topics, name both. defines: technical terms and abbreviations whose meaning it gives. uses: those a newcomer needs explained and it doesn't explain. At most ${MAX_TERMS} of each, as the text writes them.`,
    parse: parsePoints,
  },
  tasks: ({ source }) =>
    sectionTasks(source).map(({ part, range }) => {
      const text = source.slice(range.start, range.end);
      const before = paragraphs(source.slice(0, range.start)).at(-1)?.text;
      return {
        start: range.start,
        text,
        message: `<before>\n${before?.slice(-1500) ?? '(none: the paper starts here)'}\n</before>\n\n<section title="${attribute(part.title)}">\n${numbered(text)}\n</section>`,
      };
    }),
};

export interface OutlineLine extends Range {
  point: string;
  defines: string[];
  uses: string[];
}
export interface OutlinePart {
  title: string;
  role: Part['role'];
  lines: OutlineLine[];
}

/** The reverse outline: the points of the paragraphs still in the text. */
export function reverseOutline(
  source: string,
  readings: readonly Reading[] | undefined
): OutlinePart[] {
  const points = new Map(
    valuesOf<Point[]>(readings, flow.id)
      .flat()
      .map((p) => [p.opening, p])
  );
  if (!points.size) return [];
  return documentParts(source)
    .map(({ title, role, paragraphs: list }) => ({
      title,
      role,
      lines: list.flatMap((p) => {
        const found = points.get(p.text.slice(0, 80));
        if (!found) return [];
        const { point, defines, uses } = found;
        return [{ start: p.start, end: p.end, point, defines, uses }];
      }),
    }))
    .filter((p) => p.lines.length);
}

/** For a short paper these say it all; a list of findings that long isn't read. */
const MAX_STORY = 6;

export const story: ModelCheck = {
  id: 'story',
  name: 'Story',
  partOf: flow.id,
  maxFindings: MAX_STORY,
  instructions: `You check that an academic paper tells one story. You get its reverse outline (each paragraph's point, as another reader noted it, with the terms it defines and the terms it uses unexplained) and the full text of its abstract, introduction and conclusion. Report, most serious first:

- The abstract, the introduction and the conclusion disagree about the question, the approach or the answer.
- A research question, aim or hypothesis that no later paragraph answers, or an answer to a question never asked.
- A contribution that the paper lists but doesn't deliver, or delivers but doesn't list.
- A section that doesn't follow from the one before it or that the paper would read better without, and an order that makes the reader wait for something they need.
- A term or abbreviation used before the paragraph that defines it, or two names for one thing.

- The outline is a summary and may miss details, so leave out what could be explained by that.
- Quote from the abstract, the introduction, the conclusion or a heading, or quote a term as the outline gives it.
- Say in the problem which parts of the paper it concerns and what the author could do. Give no replacement.`,
  tasks({ source, readings }) {
    const outline = reverseOutline(source, readings);
    // One section has no story to compare it with.
    if (outline.length < 2) return [];
    const list = (what: string, names: string[]) =>
      names.length ? ` [${what}: ${names.join(', ')}]` : '';
    const lines = outline.map(
      ({ title, lines: points }) =>
        `${title}\n${points
          .map(
            (l, i) =>
              `  ${i + 1}. ${l.point}${list('defines', l.defines)}${list('uses', l.uses)}`
          )
          .join('\n')}`
    );
    const full = documentParts(source)
      .filter((p) => p.role !== 'body')
      .map(
        (p) =>
          `<${p.role} title="${attribute(p.title)}">\n${clip(p.paragraphs.map((q) => q.text).join('\n\n'), MAX_LENGTH)}\n</${p.role}>`
      );
    const message = [
      `<outline>\n${lines.join('\n')}\n</outline>`,
      ...full,
    ].join('\n\n');
    return [{ start: 0, text: '', message, key: message, whole: true }];
  },
};
