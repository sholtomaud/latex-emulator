/**
 * What an edit changed on the page (ADR 0053): the typeset blocks that are
 * new, gone or different, whatever the reason (a renumbered reference two
 * sections away shows here, not in the edit). Pure.
 */
import { serialize } from '../render/hnode.ts';
import type { HChild, HElement } from '../render/hnode.ts';
import { excerpt } from './outline.ts';

export interface BlockChange {
  change: 'added' | 'removed' | 'changed';
  before?: string;
  after?: string;
}

const text = (n: HChild): string =>
  typeof n === 'string' ? n : n.children.map(text).join('');
const words = (n: HElement) => excerpt(text(n), 200) || `<${n.tag}>`;

/** Past this many blocks on each side, the middle is one change. */
const MAX_BLOCKS = 400;

export function renderDiff(before: HElement, after: HElement): BlockChange[] {
  const blocks = (t: HElement) =>
    t.children.filter((c): c is HElement => typeof c !== 'string');
  let a = blocks(before);
  let b = blocks(after);
  let x = a.map(serialize);
  let y = b.map(serialize);
  const least = Math.min(x.length, y.length);
  let head = 0;
  while (head < least && x[head] === y[head]) head++;
  let tail = 0;
  while (tail < least - head && x.at(-1 - tail) === y.at(-1 - tail)) tail++;
  a = a.slice(head, a.length - tail);
  b = b.slice(head, b.length - tail);
  x = x.slice(head, x.length - tail);
  y = y.slice(head, y.length - tail);

  const out: BlockChange[] = [];
  let gone: HElement[] = [];
  let made: HElement[] = [];
  const settle = () => {
    for (let i = 0; i < Math.max(gone.length, made.length); i++)
      out.push({
        change: !gone[i] ? 'added' : !made[i] ? 'removed' : 'changed',
        ...(gone[i] ? { before: words(gone[i]) } : {}),
        ...(made[i] ? { after: words(made[i]) } : {}),
      });
    gone = [];
    made = [];
  };
  if (a.length > MAX_BLOCKS || b.length > MAX_BLOCKS) {
    gone = a;
    made = b;
    settle();
    return out;
  }
  // The longest common subsequence of blocks.
  const common = Array.from(
    { length: x.length + 1 },
    () => new Uint16Array(y.length + 1)
  );
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      common[i][j] =
        x[i] === y[j]
          ? common[i + 1][j + 1] + 1
          : Math.max(common[i + 1][j], common[i][j + 1]);
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length)
    if (i < x.length && j < y.length && x[i] === y[j]) {
      settle();
      i++;
      j++;
    } else if (
      j >= y.length ||
      (i < x.length && common[i + 1][j] >= common[i][j + 1])
    )
      gone.push(a[i++]);
    else made.push(b[j++]);
  settle();
  return out;
}
