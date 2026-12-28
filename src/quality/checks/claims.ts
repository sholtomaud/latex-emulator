/**
 * The claim checker (#58, ADR 0063): what each paragraph claims, what kind
 * of claim it is, and what it rests on. The abstract and the conclusion are
 * checked against the claims found in the rest of the paper.
 */
import type { ModelCheck, ModelTask } from '../model-checks.ts';
import { asWritten } from '../model-findings.ts';
import { documentParts, isSummary } from '../parts.ts';
import type { Part } from '../parts.ts';
import { valuesOf } from '../readings.ts';
import type { Reading } from '../readings.ts';

/** What kind of claim, as the author reads it. */
export const CLAIM_KINDS = {
  result: 'Your result',
  finding: 'Others’ finding',
  background: 'Background fact',
  speculation: 'Speculation',
} as const;
export type ClaimKind = keyof typeof CLAIM_KINDS;

/** What the claim rests on. */
export const CLAIM_SUPPORT = {
  cited: 'cited',
  shown: 'shown in the paper',
  hedged: 'hedged',
  none: 'nothing supports it',
} as const;
export type ClaimSupport = keyof typeof CLAIM_SUPPORT;

export interface Claim {
  /** The document's own words. */
  quote: string;
  kind: ClaimKind;
  support: ClaimSupport;
}

/** Of one paragraph; more is a list of its clauses. */
const MAX_CLAIMS = 10;
/** Of the body, sent along with the abstract or the conclusion. */
const MAX_LISTED = 150;

const KINDS = `result (this paper's own finding), finding (what another work found), background (a fact taken as known), speculation (what the authors suppose or expect)`;

const isKey = <T extends object>(o: T, k: unknown): k is keyof T =>
  typeof k === 'string' && Object.hasOwn(o, k);

/** The claims in an answer that the paragraph really makes. */
export function parseClaims(value: unknown, { text }: ModelTask) {
  if (!Array.isArray(value)) return null;
  const cites = /\\[a-zA-Z]*cite/.test(text);
  const out: Claim[] = [];
  for (const c of value.slice(0, MAX_CLAIMS)) {
    const { quote, kind, support } = (c ?? {}) as Record<string, unknown>;
    if (typeof quote !== 'string' || !quote.trim()) continue;
    if (!isKey(CLAIM_KINDS, kind) || !isKey(CLAIM_SUPPORT, support)) continue;
    const written = asWritten(text, quote);
    if (!text.includes(written)) continue;
    out.push({
      quote: written,
      kind,
      // A paragraph that cites nothing can't support a claim with a citation.
      support: support === 'cited' && !cites ? 'none' : support,
    });
  }
  return out;
}

const reading: ModelCheck['reading'] = {
  field: 'claims',
  shape: '[{"quote": "...", "kind": "...", "support": "..."}]',
  rules: `every claim the paragraph makes, at most ${MAX_CLAIMS}, and [] when it makes none. A claim says that something is true and could be wrong; what the authors did or will do is not a claim. quote: its exact words. kind: ${KINDS}. support: cited, shown (by this paper's own data, table, figure, proof or argument), hedged (said to be uncertain), or none.`,
  parse: parseClaims,
  edited: (value, quote, replacement) =>
    (value as Claim[]).map((c) => ({
      ...c,
      quote: c.quote.replace(quote, () => replacement),
    })),
};

const task = (p: { start: number; text: string }, part: Part) => ({
  start: p.start,
  text: p.text,
  message: `<paragraph section="${part.title.replace(/[<>"&]/g, '')}">\n${p.text}\n</paragraph>`,
});

const RULES = `- Overclaiming: words stronger than the support, such as “proves” or “causes” for a correlation, “always” for a sample, “significant” without a test. Give a replacement that says what the support allows, in the author's own words.
- Leave out what every reader in the field knows, definitions, and claims the next sentence supports.
- A citation in the sentence or right after it supports the claim. Whether the source agrees is checked elsewhere.
- Never add, invent or suggest a particular source.`;

/** Everything but the abstract and conclusion, unless that is all there is. */
function split(source: string) {
  const parts = documentParts(source);
  const body = parts.filter((p) => !isSummary(p));
  return body.length
    ? { body, summary: parts.filter(isSummary) }
    : { body: parts, summary: [] };
}

export const claims: ModelCheck = {
  id: 'claims',
  name: 'Claims',
  about: 'Claims with no support, or worded too strongly',
  instructions: `You check one paragraph of an academic text for claims that a reviewer would object to. First list its claims, then report:

- A claim of fact that has no citation, isn't shown by the paper itself and isn't hedged. Say what kind of support it needs.
${RULES}
- You see one paragraph. If the support could be in a table, figure or section it refers to, leave the claim out of the findings.`,
  reading,
  tasks: ({ source }) =>
    split(source).body.flatMap((part) =>
      part.paragraphs.map((p) => task(p, part))
    ),
};

export const summaryClaims: ModelCheck = {
  id: 'summary-claims',
  name: 'Claims',
  partOf: claims.id,
  instructions: `You check one paragraph of the abstract or the conclusion of an academic paper. Everything it claims about the paper's results must be supported by the rest of the paper. You get the paragraph and a list of the claims found in the rest of the paper, each with its section, its kind and what it rests on. First list the paragraph's claims, then report:

- A result that no claim in the rest of the paper supports, or that goes further than those do. Name the closest claim, or say there is none. The list was made by a program and may miss some, so leave out what is only a rewording or a summary of listed claims.
- A result stated with more certainty than where it is shown.
${RULES}
- An abstract needs no citations.`,
  reading: {
    ...reading,
    rules: `${reading.rules} Here shown means that the rest of the paper supports it.`,
  },
  tasks({ source, readings }) {
    const { summary } = split(source);
    if (!summary.length) return [];
    const list = bodyClaims(source, readings);
    const listed = list
      .slice(0, MAX_LISTED)
      .map(
        ({ part, claim }) =>
          `- [${part}; ${claim.kind}; ${claim.support}] ${claim.quote.replace(/\s+/g, ' ')}`
      )
      .join('\n');
    return summary.flatMap((part) =>
      part.paragraphs.map((p) => {
        const t = task(p, part);
        const message = `${t.message}\n\n<claims>\n${listed || 'None were found.'}\n</claims>`;
        return { ...t, message, key: message };
      })
    );
  },
};

/** The claims outside the abstract and conclusion, with their sections. */
function bodyClaims(source: string, readings?: readonly Reading[]) {
  const { body } = split(source);
  return valuesOf<Claim[]>(readings, claims.id)
    .flat()
    .flatMap((claim) => {
      const part = body.find((p) =>
        p.paragraphs.some((q) => q.text.includes(claim.quote))
      );
      return part ? [{ part: part.title, claim }] : [];
    });
}

export interface PlacedClaim extends Claim {
  start: number;
  end: number;
}

/** Every claim still in the text, in its order. */
export function claimList(
  source: string,
  readings: readonly Reading[]
): PlacedClaim[] {
  const out = new Map<number, PlacedClaim>();
  for (const { id } of [claims, summaryClaims])
    for (const claim of valuesOf<Claim[]>(readings, id).flat())
      for (
        let at = source.indexOf(claim.quote);
        at >= 0;
        at = source.indexOf(claim.quote, at + 1)
      )
        if (!out.has(at)) {
          out.set(at, { ...claim, start: at, end: at + claim.quote.length });
          break;
        }
  return [...out.values()].sort((a, b) => a.start - b.start);
}
