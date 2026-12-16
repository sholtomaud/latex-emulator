/**
 * The nearest name to a misspelt one ("Did you mean \textbf?", #89): the
 * optimal string alignment distance (edits, with swapped neighbours as one
 * edit), at most 1 for names up to five letters and 2 for longer ones. Like
 * most typos, the first letter must match; that also keeps a real but
 * unsupported command (\vspace) from being "corrected" to a different one
 * (\hspace). Ties go to the alphabetically first.
 */
export function closestName(
  name: string,
  candidates: readonly string[]
): string | null {
  const max = name.length > 5 ? 2 : 1;
  let best: string | null = null;
  let bestDistance = max + 1;
  for (const c of [...candidates].sort()) {
    if (c === name || c[0] !== name[0]) continue;
    if (Math.abs(c.length - name.length) > max) continue;
    const d = distance(name, c);
    if (d < bestDistance) {
      best = c;
      bestDistance = d;
    }
  }
  return best;
}

function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [
    i,
    ...Array<number>(b.length).fill(0),
  ]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}
