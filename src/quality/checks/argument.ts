/**
 * The argument checker (#59, first level, ADR 0063): what each section
 * concludes, from what, and what it takes for granted. The model finds the
 * steps; a circle among them is found by program.
 */
import type { Range } from '../../latex/source.ts';
import type { ModelCheck, ModelTask } from '../model-checks.ts';
import { asWritten } from '../model-findings.ts';
import { valuesOf } from '../readings.ts';
import type { Reading } from '../readings.ts';
import { numbered, reverseOutline, sectionTasks } from './flow.ts';

/** One step of the argument, in the document's own words. */
export interface Step {
  conclusion: string;
  premises: string[];
  /** What it needs and doesn't say, in the model's words. */
  assumes: string[];
}

/** Of one task; and premises or assumptions of one step. */
const MAX_STEPS = 8;
const MAX_PREMISES = 6;

const strings = (v: unknown) =>
  (Array.isArray(v) ? v : [])
    .filter((s): s is string => typeof s === 'string' && !!s.trim())
    .slice(0, MAX_PREMISES);

/** The steps whose conclusion and premises are really in the text. */
export function parseSteps(value: unknown, { text }: ModelTask) {
  if (!Array.isArray(value)) return null;
  const quoted = (list: string[]) =>
    list.map((q) => asWritten(text, q)).filter((q) => text.includes(q));
  return value.slice(0, MAX_STEPS).flatMap((s): Step[] => {
    const step = (s ?? {}) as Record<string, unknown>;
    const [conclusion] = quoted(strings([step.conclusion]));
    const premises = quoted(strings(step.premises));
    const assumes = strings(step.assumes).map((a) =>
      a.replace(/\s+/g, ' ').trim().slice(0, 200)
    );
    return conclusion && premises.length + assumes.length
      ? [{ conclusion, premises, assumes }]
      : [];
  });
}

export const argument: ModelCheck = {
  id: 'argument',
  name: 'Argument',
  about: 'Conclusions that don’t follow, missing steps and circular reasoning',
  instructions: `You check the reasoning in one section of an academic text, as a careful reviewer would. You get its paragraphs and, where known, what the sections before it say. First list the steps of its argument, then report:

- A conclusion that doesn't follow from the reasons given, even if they are true. Say what they do show.
- A missing step: something the conclusion needs that is neither said nor obvious to a reader in this field. Say what it is.
- Circular reasoning: a reason that is only the conclusion in other words, or that rests on it.
- A likely other explanation of the evidence that the section doesn't mention.
- Two statements that can't both be true.

- Judge the reasoning, not whether the reasons themselves are true or cited, and not the wording.
- What an earlier section shows is not a missing step. Neither is a hedged guess that is called one.
- Many sections, such as a method, only describe. No steps and no findings is the right answer for those.
- Quote the conclusion or the sentence where the step is made. Give no replacement: the author has to decide.`,
  reading: {
    field: 'steps',
    shape:
      '[{"conclusion": "...", "premises": ["..."], "assumes": ["..."]}, ...]',
    rules: `the steps of the argument, at most ${MAX_STEPS}, and [] when the section makes none. conclusion: its exact words. premises: the exact words of each reason the section gives for it. assumes: what it needs and doesn't say, in your own short words, or [].`,
    parse: parseSteps,
  },
  tasks: ({ source, readings }) => {
    const outline = reverseOutline(source, readings);
    return sectionTasks(source).map(({ part, range }) => {
      const text = source.slice(range.start, range.end);
      const earlier = outline
        .filter((p) => p.role !== 'abstract')
        .flatMap((p) => p.lines)
        .filter((l) => l.end <= range.start)
        .map((l) => `- ${l.point}`)
        .join('\n');
      return {
        start: range.start,
        text,
        message: `${earlier ? `<earlier>\n${earlier}\n</earlier>\n\n` : ''}<section title="${part.title.replace(/[<>"&]/g, '')}">\n${numbered(text)}\n</section>`,
      };
    });
  },
};

export interface PlacedStep extends Step, Range {
  /** Its reasons rest, in the end, on itself. */
  circular: boolean;
}

/** The steps still in the text, in its order. */
export function argumentSteps(
  source: string,
  readings: readonly Reading[] | undefined
): PlacedStep[] {
  const steps = valuesOf<Step[]>(readings, argument.id)
    .flat()
    .filter((s) => source.includes(s.conclusion));
  const words = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const same = (a: string, b: string) => {
    const [x, y] = [words(a), words(b)];
    return x.includes(y) || y.includes(x);
  };
  /** The steps that conclude what this one starts from. */
  const under = (step: Step) =>
    steps.filter((s) => step.premises.some((p) => same(p, s.conclusion)));
  const circular = (step: Step) => {
    const seen = new Set<Step>();
    const next = under(step);
    for (let s = next.pop(); s; s = next.pop()) {
      if (s === step) return true;
      if (seen.has(s)) continue;
      seen.add(s);
      next.push(...under(s));
    }
    return false;
  };
  return steps
    .map((s) => {
      const start = source.indexOf(s.conclusion);
      return {
        ...s,
        start,
        end: start + s.conclusion.length,
        circular: circular(s),
      };
    })
    .sort((a, b) => a.start - b.start);
}
