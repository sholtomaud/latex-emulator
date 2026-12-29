/**
 * What an instruction such as “clean up section 3 and check we’re safe to
 * submit” asks for (#111, ADR 0064): which areas to check, and which
 * sections may be edited. The model reads the instruction; what it answers
 * can only choose from these. Pure.
 */
import { parseAnswer } from '../model-findings.ts';
import type { Section } from '../../latex/sections.ts';

export const AREAS = {
  grammar: {
    name: 'Grammar and tense',
    about: 'grammar, tense, clarity and house style of the wording',
    /** The model checks it runs; their notes begin with the check's name. */
    checks: ['grammar', 'clarity', 'house-style'],
    notes: ['Grammar', 'Clarity', 'House style'],
  },
  formatting: {
    name: 'Formatting',
    about:
      'lines and tables too wide for the page, figures and tables, page limits and what the journal requires',
    checks: [],
    notes: ['Formatting'],
  },
  originality: {
    name: 'Originality',
    about: 'text shared with other papers, quotations without a citation',
    checks: [],
    notes: ['Originality'],
  },
  references: {
    name: 'References',
    about: 'dead or wrong DOIs, duplicates, retracted papers',
    checks: [],
    notes: ['References', 'Retraction check'],
  },
  notation: {
    name: 'Notation and numbers',
    about: 'symbols, units, numbers that disagree',
    checks: ['notation', 'numbers'],
    notes: ['Notation', 'Numbers'],
  },
  argument: {
    name: 'Claims and argument',
    about: 'unsupported claims, the reasoning, the flow and the story',
    checks: ['claims', 'flow', 'argument'],
    notes: ['Claims', 'Flow', 'Story', 'Argument'],
  },
} as const satisfies Record<
  string,
  { name: string; about: string; checks: string[]; notes: string[] }
>;
export type AreaId = keyof typeof AREAS;
export const AREA_IDS = Object.keys(AREAS) as AreaId[];

export interface PassPlan {
  areas: AreaId[];
  /** Indexes into the document's sections; null: all of it. */
  sections: number[] | null;
}

export const EVERYTHING: PassPlan = { areas: AREA_IDS, sections: null };

export const PLAN_SYSTEM = `You read an instruction about an academic paper and choose what to run. You don't carry it out.

The areas:
${AREA_IDS.map((id) => `- ${id}: ${AREAS[id].about}`).join('\n')}

Answer with one JSON object and nothing else: {"areas": ["..."], "sections": [1, 2]}

- areas: those the instruction asks for. Asking whether the paper is ready or safe to submit asks for all of them. If it isn't clear, choose all of them.
- sections: the ids of the sections whose wording the instruction asks to work on, or [] when it names none.`;

/** The sections as the author would call them. */
export function sectionNames(source: string, sections: Section[]): string[] {
  let n = 0;
  return sections.map(({ title, range }) => {
    const heading = /^\\(chapter|section)(\*?)/.exec(
      source.slice(range.start, range.start + 12)
    );
    if (!heading) return title;
    return heading[2] ? `“${title}”` : `${heading[1]} ${++n}, “${title}”`;
  });
}

export const planMessage = (instruction: string, names: string[]) =>
  `<instruction>\n${instruction.trim().slice(0, 1000)}\n</instruction>\n\n<sections>\n${names.map((name, i) => `id ${i}: ${name}`).join('\n')}\n</sections>`;

/** The plan in a reply; everything when it can't be read. */
export function parsePlan(reply: string, sectionCount: number): PassPlan {
  const { areas, sections } = parseAnswer(reply) ?? {};
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const chosen = AREA_IDS.filter((id) => list(areas).includes(id));
  const inside = [...new Set(list(sections))]
    .filter(
      (i): i is number =>
        Number.isInteger(i) &&
        (i as number) >= 0 &&
        (i as number) < sectionCount
    )
    .sort((a, b) => a - b);
  return {
    areas: chosen.length ? chosen : AREA_IDS,
    sections: inside.length ? inside : null,
  };
}

/**
 * Where an area is checked; null: everywhere. References, the page and
 * originality are always about the whole paper. When every area is asked
 * for, only the wording keeps to the named sections: “safe to submit” is
 * about the whole paper too.
 */
export const sectionsFor = (area: AreaId, plan: PassPlan): number[] | null =>
  AREAS[area].checks.length &&
  (area === 'grammar' || plan.areas.length < AREA_IDS.length)
    ? plan.sections
    : null;

/** What will be done, for the author to see that it was understood. */
export function describePlan(plan: PassPlan, names: string[]): string {
  const called = (areas: AreaId[]) =>
    areas.map((id) => AREAS[id].name).join(', ');
  const what =
    plan.areas.length === AREA_IDS.length ? 'Every area' : called(plan.areas);
  const inside = plan.areas.filter((id) => sectionsFor(id, plan));
  if (!inside.length) return `${what}, in the whole document.`;
  const where = plan.sections!.map((i) => names[i]).join(' and ');
  return inside.length === plan.areas.length
    ? `${what}, only in ${where}.`
    : `${what}. ${called(inside)} only in ${where}, the rest in the whole document.`;
}
