// Convert `pdftotext -bbox-layout` XHTML into a compact JSON list of pages and
// text lines: { pages: [{ width, height, lines: [{ text, xMin, yMin, xMax, yMax, words }] }] }
// where words is [{ text, xMin, xMax, yMin, yMax }]: a word's own box, from
// its font's ascent and descent (lines mixing fonts are taller than either).
// Coordinates are PDF points (1/72 in) from the page's top-left corner.
// More arguments are `pdftocairo -svg` pages, in order: from them each line gets
// the baseline of its first glyph, for fonts whose descriptor hasn't their
// ascent (Linux Libertine's), where the box doesn't tell it.
import fs from 'node:fs';

const html = fs.readFileSync(process.argv[2], 'utf8');
const num = (s) => Math.round(Number(s) * 100) / 100;
const decode = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

/** Where each glyph is drawn. */
const svgs = process.argv
  .slice(3)
  .map((file) =>
    [
      ...fs
        .readFileSync(file, 'utf8')
        .matchAll(/<use [^>]*\bx="([\d.]+)" y="([\d.]+)"/g),
    ].map((g) => ({ x: Number(g[1]), y: Number(g[2]) }))
  );

const pages = [];
for (const page of html.matchAll(
  /<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g
)) {
  const lines = [];
  for (const line of page[3].matchAll(
    /<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/line>/g
  )) {
    const words = [
      ...line[5].matchAll(
        /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/word>/g
      ),
    ].map((w) => ({
      text: decode(w[5]),
      xMin: num(w[1]),
      xMax: num(w[3]),
      yMin: num(w[2]),
      yMax: num(w[4]),
    }));
    const [x, top] = [Number(line[1]), Number(line[2])];
    const [first] = (svgs[pages.length] ?? [])
      .filter((g) => Math.abs(g.x - x) < 0.6 && g.y > top && g.y < top + 24)
      .toSorted((a, b) => a.y - b.y);
    lines.push({
      text: words.map((w) => w.text).join(' '),
      xMin: num(line[1]),
      yMin: num(line[2]),
      xMax: num(line[3]),
      yMax: num(line[4]),
      ...(first ? { baseline: num(first.y) } : {}),
      words,
    });
  }
  pages.push({ width: num(page[1]), height: num(page[2]), lines });
}
process.stdout.write(JSON.stringify({ pages }, null, 2) + '\n');
