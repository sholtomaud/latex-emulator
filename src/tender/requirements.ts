/**
 * What a tender's documents ask for (ADR 0072): their text, split into
 * clauses, and the clauses that say must, shall or should, or tell the
 * bidder to do something. A person checks the list before using it. Pure.
 */
export interface Requirement {
  /** The buyer's clause number, or R1, R2… for one without. */
  id: string;
  text: string;
  /** "should" is asked for, and "must" has to be met. */
  kind: 'must' | 'should';
  /** The heading it was under, as written. */
  heading: string;
  /** "500 words", when the clause limits the answer. */
  limit?: string;
}

const NUMBER =
  /^(\(?[a-z]\)|\(?[ivx]+\)|[A-Z]{0,3}\d+(?:\.\d+)*[a-z]?)[.):]?\s+(?=\S)/;
const BULLET = /^[•▪◦‣·*–-]\s+/;
/** A line of a table of contents. */
const CONTENTS = /\.{4,}\s*\d+\s*$|…\s*\d+\s*$/;

const MUST =
  /\b(must|shall|(is|are|be) required to|(is|are) mandatory|needs? to)\b/i;
const SHOULD =
  /\b(should|(is|are) (expected|encouraged|invited) to|desirable|would be an advantage)\b/i;
/** "Describe your method": a question put as an order. */
const ASKS =
  /^(please\s+)?(describe|provide|explain|demonstrate|set out|state|submit|include|confirm|detail|outline|give|list|show|complete|attach|identify|specify)\b/i;
/** The buyer saying what the buyer does. */
const BUYER =
  /^(the\s+)?(authority|council|buyer|customer|client|agency|department|university|purchaser|principal|contracting (authority|entity)|we)\s+(shall|must|will|should|may|reserves?)\b/i;

const LIMIT =
  /\b(?:max(?:imum|\.)?(?: of)?|up to|no more than|not (?:to )?exceed(?:ing)?|at most|limit(?:ed)?(?: of| to|:)?|within)\s*(\d[\d,]*)\s*(?:A4 |single-sided |sides of )*(word|page|character)s?\b/i;
const LIMIT_AFTER =
  /\b(\d[\d,]*)\s*(word|page|character)s?\s*(?:max(?:imum)?|limit)\b/i;

interface Clause {
  number: string;
  text: string;
}

export function findRequirements(source: string): Requirement[] {
  const found: Requirement[] = [];
  const used = new Map<string, number>();
  let heading = '';
  let parent = '';
  let unnumbered = 0;
  for (const { number, text } of clauses(source)) {
    if (isHeading(number, text)) {
      heading = [number, text].filter(Boolean).join(' ');
      parent = number.replace(/\.$/, '');
      continue;
    }
    const letter = /^\(?[a-z]+\)/.test(number);
    const bare = number.replace(/[.:]$/, '');
    if (number && !letter) parent = bare;
    const asked = kindOf(text);
    if (!asked) continue;
    let id = letter
      ? `${parent}(${number.replace(/[().]/g, '')})`
      : bare || `R${++unnumbered}`;
    const times = (used.get(id) ?? 0) + 1;
    used.set(id, times);
    if (times > 1) id += `-${times}`;
    const limit = LIMIT.exec(text) ?? LIMIT_AFTER.exec(text);
    found.push({
      id,
      text,
      kind: asked,
      heading,
      ...(limit ? { limit: `${limit[1]} ${limit[2].toLowerCase()}s` } : {}),
    });
  }
  return found;
}

/** Paragraphs, with the lines a PDF broke joined again. */
function clauses(source: string): Clause[] {
  const out: Clause[] = [];
  let open = false;
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line || CONTENTS.test(line)) {
      open = false;
      continue;
    }
    // "…for\n5 years" is a line that broke before a number, not clause 5.
    const wrapped = open && /^\d+\s+\p{Ll}/u.test(line);
    const number = wrapped ? null : NUMBER.exec(line);
    const bullet = BULLET.exec(line);
    if (number)
      out.push({
        number: line.slice(0, number[0].length).trim(),
        text: line.slice(number[0].length),
      });
    else if (bullet)
      out.push({ number: '', text: line.slice(bullet[0].length) });
    else if (open && !isHeading(out.at(-1)!.number, out.at(-1)!.text))
      out.at(-1)!.text += ` ${line}`;
    else out.push({ number: '', text: line });
    open = true;
  }
  return out;
}

/** Short, asks for nothing, and doesn't end as a sentence does. */
const isHeading = (number: string, text: string) =>
  text.length <= 80 &&
  !/[.;:,?!]$/.test(text) &&
  !kindOf(text) &&
  (/^[A-Z]?\d/.test(number) || (!number && /^\p{Lu}/u.test(text)));

const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

function kindOf(text: string): Requirement['kind'] | null {
  let kind: Requirement['kind'] | null = null;
  for (const { segment } of segmenter.segment(text)) {
    // "The Buyer must receive tenders, and tenderers must sign them."
    const rest = segment.trim().replace(BUYER, '');
    if (MUST.test(rest) || ASKS.test(rest)) return 'must';
    if (SHOULD.test(rest)) kind = 'should';
  }
  return kind;
}
