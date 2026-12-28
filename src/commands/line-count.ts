/** How many lines of text these boxes make, from their heights. Pure. */
export function countLines(boxes: { top: number; height: number }[]): number {
  let lines = 0;
  let bottom = -Infinity;
  let height = 0;
  for (const b of boxes
    .filter((x) => x.height > 0)
    .toSorted((a, c) => a.top - c.top)) {
    // Less than half level with what is above it: a new line.
    if (bottom - b.top < Math.min(height, b.height) / 2) lines++;
    bottom = Math.max(bottom, b.top + b.height);
    height = b.height;
  }
  return lines;
}
