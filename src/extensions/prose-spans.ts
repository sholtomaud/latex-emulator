/**
 * The document's prose for checkers (ADR 0069), as the app's own rules read
 * it: no maths, commands, keys or comments. Each span is a stretch of text
 * just as it is in the source, so an offset in it is one in the source. Pure.
 */
import { proseRuns } from '../latex/lint/prose.ts';
import { parse } from '../latex/parser/parser.ts';

export interface ProseSpan {
  start: number;
  end: number;
  text: string;
}

export function proseSpans(source: string): ProseSpan[] {
  const spans: ProseSpan[] = [];
  const add = (start: number, end: number) =>
    spans.push({ start, end, text: source.slice(start, end) });
  for (const run of proseRuns(parse(source).root)) {
    let start = -1;
    let end = -1;
    for (const n of run) {
      const plain = n.kind === 'text' || n.kind === 'space';
      if (plain && n.range.start === end) {
        end = n.range.end;
        continue;
      }
      if (start >= 0) add(start, end);
      [start, end] = plain ? [n.range.start, n.range.end] : [-1, -1];
    }
    if (start >= 0) add(start, end);
  }
  return spans.filter((s) => s.text.trim()).sort((a, b) => a.start - b.start);
}
