/**
 * Signs that a paper describes something that could be protected or sold
 * (#81), read from its own sentences on this device. Pure.
 */
import { proseRuns } from '../latex/lint/prose.ts';
import { analyzeDocument } from '../latex/document/structure.ts';
import { parse } from '../latex/parser/parser.ts';

const MADE =
  /\b(?:we|our|this (?:paper|work|study))\b.{0,80}\b(?:invent|develop|design|engineer|build|built|fabricat|synthesi[sz]|prototyp|introduc|present|releas)\w*\b.{0,80}\b(?:device|sensor|instrument|apparatus|prototype|material|compound|catalyst|alloy|coating|vaccine|drug|assay|biomarker|software|toolkit|platform|dataset|chip|battery|electrode|process for|method for)\b/i;
const SAID =
  /\b(?:patent(?:ed|s|able)?|spin-?(?:out|off)|commerciali[sz]\w*|licen[cs]ing deal)\b/i;
const MOST = 3;

export function spinOutSigns(source: string): string[] {
  const { root } = parse(source);
  const { body } = analyzeDocument(root);
  return proseRuns({ ...root, children: body })
    .flatMap((run) =>
      run
        .map((n) => ('value' in n ? String(n.value) : ' '))
        .join('')
        .replace(/\s+/g, ' ')
        .trim()
        .split(/(?<=[.!?]) (?=\p{Lu})/u)
    )
    .filter((s) => MADE.test(s) || SAID.test(s))
    .slice(0, MOST);
}
