/**
 * The zettels around what is being written (ADR 0070): the ones the
 * section under the caret draws on, and a small graph of them and their
 * neighbours. Pure.
 */
import { documentSections } from '../latex/sections.ts';
import type { Section } from '../latex/sections.ts';
import type { Range } from '../latex/source.ts';
import { parse } from '../latex/parser/parser.ts';
import { citeKeyRanges } from '../references/cite-check.ts';
import { parent } from '../../zotero-plugin/src/luhmann.ts';
import type { ZettelNode } from '../../zotero-plugin/src/protocol.ts';
import { linksAt } from './links.ts';
import type { ZettelLink } from './links.ts';

export function sectionAt(source: string, offset: number): Section {
  const all = documentSections(parse(source).root, source);
  return all.findLast((s) => s.range.start <= offset) ?? all[0];
}

/** IDs of the zettels a range draws on: linked there, or on a work it cites. */
export function seedsIn(
  zettels: ZettelNode[],
  links: ZettelLink[],
  source: string,
  range: Range
): string[] {
  const linked = new Set(
    linksAt(links, { ...range, quote: '' }).map((l) => l.key)
  );
  const cited = new Set(
    citeKeyRanges(source.slice(range.start, range.end)).map((k) => k.key)
  );
  return zettels
    .filter(
      (z) =>
        linked.has(z.key) || z.sources.some((s) => cited.has(s.citationKey))
    )
    .map((z) => z.id);
}

export interface GraphNode {
  id: string;
  title: string;
  /** There only because it is next to one the section draws on. */
  near: boolean;
}

export interface Graph {
  nodes: GraphNode[];
  /** Related in Zotero, or a branch and what it branches from. */
  edges: { from: string; to: string; kind: 'link' | 'branch' }[];
  /** How many were left out. */
  more: number;
}

export function graphAround(
  zettels: ZettelNode[],
  seeds: string[],
  limit: number
): Graph {
  const byId = new Map(zettels.map((z) => [z.id, z]));
  const children = new Map<string, string[]>();
  for (const { id } of zettels) {
    const up = parent(id);
    if (up) children.set(up, [...(children.get(up) ?? []), id]);
  }
  const own = [...new Set(seeds)].filter((id) => byId.has(id));
  const wanted = new Set(own);
  for (const id of own) {
    for (const link of byId.get(id)!.links) wanted.add(link);
    const up = parent(id);
    if (up && byId.has(up)) wanted.add(up);
    for (const child of children.get(id) ?? []) wanted.add(child);
  }
  const ids = [...wanted].filter((id) => byId.has(id));
  const shown = ids.slice(0, limit);
  const has = new Set(shown);
  const edges: Graph['edges'] = [];
  for (const id of shown) {
    for (const to of byId.get(id)!.links)
      if (has.has(to) && !edges.some((e) => e.from === to && e.to === id))
        edges.push({ from: id, to, kind: 'link' });
    const up = parent(id);
    if (up && has.has(up)) edges.push({ from: id, to: up, kind: 'branch' });
  }
  return {
    nodes: shown.map((id, i) => ({
      id,
      title: byId.get(id)!.title,
      near: i >= own.length,
    })),
    edges,
    more: ids.length - shown.length,
  };
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Places for the nodes: linked ones pulled together, all pushed apart, from
 * a fixed start, then fitted to the box. The same graph is always drawn the
 * same way.
 */
export function layOut(
  { nodes, edges }: Graph,
  width: number,
  height: number,
  margin: number
): Point[] {
  const n = nodes.length;
  if (n === 1) return [{ x: width / 2, y: height / 2 }];
  const at = nodes.map((_, i): Point => {
    // A sunflower's pattern: spread, and no two in line.
    const r = Math.sqrt((i + 0.5) / n);
    const a = i * 2.39996;
    return { x: r * Math.cos(a), y: r * Math.sin(a) };
  });
  const index = new Map(nodes.map((x, i) => [x.id, i]));
  const apart = 1.6 / Math.sqrt(n);
  for (let step = 0; step < 200; step++) {
    const move = at.map(() => ({ x: 0, y: 0 }));
    const push = (i: number, j: number, f: number) => {
      const dx = at[i].x - at[j].x;
      const dy = at[i].y - at[j].y;
      const d = Math.hypot(dx, dy) || 0.001;
      const by = f / d;
      move[i].x += dx * by;
      move[i].y += dy * by;
      move[j].x -= dx * by;
      move[j].y -= dy * by;
    };
    const distance = (i: number, j: number) =>
      Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y) || 0.001;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        push(i, j, (apart * apart) / distance(i, j));
    for (const e of edges) {
      const i = index.get(e.from)!;
      const j = index.get(e.to)!;
      push(i, j, -(distance(i, j) ** 2) / apart);
    }
    const heat = 0.12 * (1 - step / 200);
    move.forEach((m, i) => {
      // A pull to the middle keeps separate groups in the picture.
      m.x -= at[i].x * 0.3;
      m.y -= at[i].y * 0.3;
      const d = Math.hypot(m.x, m.y) || 1;
      at[i].x += (m.x / d) * Math.min(d, heat);
      at[i].y += (m.y / d) * Math.min(d, heat);
    });
  }
  const fit = (axis: 'x' | 'y', size: number) => {
    const all = at.map((p) => p[axis]);
    const low = Math.min(...all);
    const span = Math.max(...all) - low || 1;
    return (v: number) => margin + ((v - low) / span) * (size - 2 * margin);
  };
  const x = fit('x', width);
  const y = fit('y', height);
  return at.map((p) => ({ x: x(p.x), y: y(p.y) }));
}

/** Zettels with every word of the query somewhere in them. */
export function matching(zettels: ZettelNode[], query: string): ZettelNode[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return zettels.filter((z) => {
    const text = [
      z.id,
      z.title,
      z.body,
      ...z.tags,
      ...z.sources.flatMap((s) => [s.title, s.citationKey]),
    ]
      .join('\n')
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
