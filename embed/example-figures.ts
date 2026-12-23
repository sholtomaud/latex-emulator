/**
 * The example host's own figures, as SVG text: a diagram of a tank, and a
 * chart of a run of it. Standing in for GSSK Studio's model and simulation.
 */
const INK = '#191919';
const MUTED = '#666666';
const GRID = '#e4e3df';
const BLUE = '#257de0';

const svg = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="sans-serif" font-size="13"><rect width="${width}" height="${height}" fill="#fff"/>${body}</svg>`;

export function diagramSvg(inflow: number): string {
  const arrow = (x: number) =>
    `<path d="M${x} 80h84" stroke="${INK}" stroke-width="2"/><path d="M${x + 82} 74l12 6-12 6z" fill="${INK}"/>`;
  return svg(
    480,
    160,
    `<circle cx="60" cy="80" r="34" fill="none" stroke="${INK}" stroke-width="2"/>
<text x="60" y="84" text-anchor="middle" fill="${INK}">Rain</text>
${arrow(96)}<text x="138" y="66" text-anchor="middle" fill="${MUTED}">${inflow} L/min</text>
<path d="M196 116V72a44 44 0 0 1 88 0v44z" fill="none" stroke="${INK}" stroke-width="2"/>
<text x="240" y="90" text-anchor="middle" fill="${INK}">Tank</text>
${arrow(288)}<text x="330" y="66" text-anchor="middle" fill="${MUTED}">5% per min</text>
<text x="394" y="84" fill="${INK}">Outflow</text>`
  );
}

/** dL/dt = inflow − 0.05 L, from empty: L = 20 · inflow · (1 − e^(−t/20)). */
export function chartSvg(inflow: number): string {
  const [left, right, top, bottom] = [56, 16, 16, 48];
  const [width, height] = [480, 280];
  const x = (t: number) => left + (t / 100) * (width - left - right);
  const y = (l: number) =>
    height - bottom - (l / 200) * (height - top - bottom);
  const grid = [0, 50, 100, 150, 200]
    .map(
      (l) =>
        `<path d="M${left} ${y(l)}H${width - right}" stroke="${l ? GRID : MUTED}"/><text x="${left - 8}" y="${y(l) + 4}" text-anchor="end" fill="${MUTED}">${l}</text>`
    )
    .join('');
  const ticks = [0, 25, 50, 75, 100]
    .map(
      (t) =>
        `<text x="${x(t)}" y="${height - bottom + 18}" text-anchor="middle" fill="${MUTED}">${t}</text>`
    )
    .join('');
  const line = Array.from({ length: 101 }, (_, t) => {
    const level = 20 * inflow * (1 - Math.exp(-t / 20));
    return `${t ? 'L' : 'M'}${x(t).toFixed(1)} ${y(level).toFixed(1)}`;
  }).join('');
  return svg(
    width,
    height,
    `${grid}${ticks}
<text x="${(left + width - right) / 2}" y="${height - 8}" text-anchor="middle" fill="${INK}">Time (min)</text>
<text transform="translate(14 ${(top + height - bottom) / 2}) rotate(-90)" text-anchor="middle" fill="${INK}">Water in the tank (L)</text>
<path d="${line}" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linejoin="round"/>`
  );
}
