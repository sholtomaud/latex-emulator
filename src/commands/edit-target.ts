/**
 * Where an edit goes (ADR 0053): the exact words to replace, or a part of
 * the document by the id get_outline gave it. Never a bare line number,
 * which moves as the author types. An id's text must be as it was when it
 * was read (`rev`), so an edit never lands on words nobody has seen. Pure.
 */
import { locateQuote } from '../assistant/edits.ts';
import type { Range } from '../latex/source.ts';
import { CommandError } from './command.ts';
import { buildOutline, findNode } from './outline.ts';

export interface EditTarget {
  quote?: string;
  line?: number;
  id?: string;
  rev?: string;
  place?: 'replace' | 'before' | 'after';
}

/** The range to replace, and the text to put there. */
export function placeEdit(
  source: string,
  target: EditTarget,
  replacement: string
): Range & { text: string } {
  const { quote, id, place = 'replace' } = target;
  if ((quote === undefined) === (id === undefined))
    throw new CommandError(
      'invalid-arguments',
      'Give either quote (the exact text) or id (from get_outline).'
    );
  if (quote !== undefined) {
    if (place === 'replace' && quote === replacement)
      throw new CommandError(
        'refused',
        'The replacement is the same as the quote.'
      );
    const at = locateQuote(source, quote, target.line);
    if ('problem' in at) throw new CommandError('not-found', at.problem);
    if (place === 'replace') return { ...at, text: replacement };
    const point = place === 'before' ? at.start : at.end;
    return { start: point, end: point, text: replacement };
  }
  const node = findNode(buildOutline(source), id!);
  if (!node)
    throw new CommandError(
      'not-found',
      `Nothing in the document has the id ${id}: its text may have changed. Read get_outline again.`
    );
  if (place !== 'replace') {
    // On its own: a blank line between it and what it is beside.
    const point = place === 'before' ? node.start : node.end;
    const text = replacement.trim();
    return {
      start: point,
      end: point,
      text: place === 'before' ? `${text}\n\n` : `\n\n${text}`,
    };
  }
  if (target.rev === undefined)
    throw new CommandError(
      'invalid-arguments',
      'To replace a part by its id, give its rev from when you read it.'
    );
  if (target.rev !== node.rev)
    throw new CommandError(
      'stale',
      `${id} has changed since you read it: read it again with get_node.`
    );
  if (source.slice(node.start, node.end) === replacement)
    throw new CommandError(
      'refused',
      'That is what the document says already.'
    );
  return { start: node.start, end: node.end, text: replacement };
}
