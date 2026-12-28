import type { RootNode } from '../ast/nodes.ts';
import { flatDocument, toNumber } from './flat-text.ts';
import type { FlatText } from './flat-text.ts';

/**
 * Numbers with units, as the text writes them: “5 kg”, “3 m s⁻¹”, “3 m/s”.
 * The SI brochure's units and prefixes (9th ed., tables 2, 4, 7 and 8) and
 * the abbreviations people write instead of them.
 */

/** Exponents of mass, length, time, temperature, current, amount. */
type Dimension = readonly [number, number, number, number, number, number];

/** symbol: [dimension, prefixes, other ways it is written] */
const BASE: Record<string, [Dimension, string, string?]> = {
  g: [[1, 0, 0, 0, 0, 0], 'kmµn', 'gm gms'],
  m: [[0, 1, 0, 0, 0, 0], 'kcmµn'],
  s: [[0, 0, 1, 0, 0, 0], 'mµn', 'sec secs'],
  K: [[0, 0, 0, 1, 0, 0], 'm'],
  mol: [[0, 0, 0, 0, 0, 1], 'mµn'],
  Hz: [[0, 0, -1, 0, 0, 0], 'kMG'],
  N: [[1, 1, -2, 0, 0, 0], 'kM'],
  Pa: [[1, -1, -2, 0, 0, 0], 'hkMG'],
  J: [[1, 2, -2, 0, 0, 0], 'mkMGTP'],
  W: [[1, 2, -3, 0, 0, 0], 'mkMGT'],
  Wh: [[1, 2, -2, 0, 0, 0], 'kMGT'],
  eV: [[1, 2, -2, 0, 0, 0], 'kMG'],
  V: [[1, 2, -3, 0, -1, 0], 'mk'],
  L: [[0, 3, 0, 0, 0, 0], 'mµ'],
  ha: [[0, 2, 0, 0, 0, 0], ''],
  t: [[1, 0, 0, 0, 0, 0], ''],
  min: [[0, 0, 1, 0, 0, 0], '', 'mins'],
  h: [[0, 0, 1, 0, 0, 0], '', 'hr hrs'],
  d: [[0, 0, 1, 0, 0, 0], ''],
  yr: [[0, 0, 1, 0, 0, 0], '', 'yrs'],
  '°C': [[0, 0, 0, 1, 0, 0], ''],
};

/** Written with the wrong capitals, or shortened differently. */
const OTHERS: Record<string, string> = {
  Kg: 'kg',
  KG: 'kg',
  kgs: 'kg',
  Km: 'km',
  kms: 'km',
  msec: 'ms',
  msecs: 'ms',
  Khz: 'kHz',
  KHz: 'kHz',
  Mhz: 'MHz',
  Ghz: 'GHz',
  Kw: 'kW',
  KW: 'kW',
  kw: 'kW',
  kwh: 'kWh',
  KWh: 'kWh',
};

/** Every way to write a unit → its symbol and dimension. */
const FORMS = new Map<string, { symbol: string; dimension: Dimension }>();
for (const [name, [dimension, prefixes, others]] of Object.entries(BASE)) {
  FORMS.set(name, { symbol: name, dimension });
  for (const p of prefixes)
    FORMS.set(p + name, { symbol: p + name, dimension });
  for (const o of others?.split(' ') ?? [])
    FORMS.set(o, { symbol: name, dimension });
}
for (const p of ['', 'm', 'µ'])
  FORMS.set(`${p}l`, { symbol: `${p}L`, dimension: BASE.L[0] });
for (const [form, symbol] of Object.entries(OTHERS))
  FORMS.set(form, FORMS.get(symbol)!);

/**
 * Units that nothing else is written like after a number: “5kg” is five
 * kilograms, but “5m” may be five million, and “3D” isn't three days.
 */
const DISTINCT = new Set(
  `kg mg µg km cm mm µm nm ms µs Hz kHz MHz GHz Pa kPa hPa MPa GPa kJ MJ GJ
   kW MW GW Wh kWh MWh GWh mL ml µL ha min mol mmol eV keV MeV GeV kV mV
   °C`.split(/\s+/)
);

export const isDistinct = (form: string): boolean => DISTINCT.has(form);

export interface UnitToken {
  /** As written. */
  form: string;
  symbol: string;
  power: number;
  start: number;
  end: number;
}

export interface Unit {
  tokens: UnitToken[];
  /** The same for every way to write it. */
  id: string;
  /** Units that can be compared share it: kg and g, h and s. */
  dimension: string;
  /** “m/s” or “m s⁻¹”; null when it is neither. */
  style: 'slash' | 'powers' | null;
  start: number;
  end: number;
}

const TOKEN = /([A-Za-zµμ]+|°C)([-−]?\d)?(?![\p{L}\p{N}])/uy;
const SEPARATOR = /\s*[/·]\s*|\s+/y;

/** The unit that begins at `at`, as far as it goes. */
export function unitAt(text: string, at: number): Unit | null {
  const tokens: UnitToken[] = [];
  let slash = false;
  let i = at;
  for (;;) {
    TOKEN.lastIndex = i;
    const m = TOKEN.exec(text);
    const form = m?.[1].replace('μ', 'µ');
    const known = form && FORMS.get(form);
    if (!m || !known) break;
    const power = Number((m[2] ?? '1').replace('−', '-'));
    tokens.push({
      form,
      symbol: known.symbol,
      power: slash ? -power : power,
      start: i,
      end: i + m[0].length,
    });
    SEPARATOR.lastIndex = i + m[0].length;
    const s = SEPARATOR.exec(text);
    if (!s) break;
    if (s[0].includes('/')) slash = true;
    i += m[0].length + s[0].length;
  }
  if (!tokens.length) return null;
  const powers = new Map<string, number>();
  const dimension = [0, 0, 0, 0, 0, 0];
  for (const t of tokens) {
    powers.set(t.symbol, (powers.get(t.symbol) ?? 0) + t.power);
    FORMS.get(t.form)!.dimension.forEach(
      (d, k) => (dimension[k] += d * t.power)
    );
  }
  const end = tokens.at(-1)!.end;
  return {
    tokens,
    id: [...powers]
      .map(([symbol, power]) => `${symbol}${power}`)
      .sort()
      .join(' '),
    dimension: dimension.join(' '),
    style: text.slice(at, end).includes('/')
      ? 'slash'
      : tokens.some((t) => t.power < 0)
        ? 'powers'
        : null,
    start: at,
    end,
  };
}

/** `text` is a unit and nothing else. */
export function unitIn(text: string): Unit | null {
  const unit = unitAt(text, 0);
  return unit?.end === text.length ? unit : null;
}

export interface Quantity {
  flat: FlatText;
  /** Where the number begins in flat.text. */
  start: number;
  /** The number as written. */
  number: string;
  value: number;
  /** Nothing is between the number and the unit. */
  joined: boolean;
  unit: Unit;
}

const NUMBER =
  /(?<![\p{L}\p{N}.,/-])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d*\.\d+|\d+)(\s*)(?=[A-Za-zµμ°])/gu;

const cache = new WeakMap<RootNode, Quantity[]>();

/** Every number with a unit in the document. */
export function quantities(root: RootNode): Quantity[] {
  const known = cache.get(root);
  if (known) return known;
  const out: Quantity[] = [];
  for (const flat of flatDocument(root))
    for (const m of flat.text.matchAll(NUMBER)) {
      const unit = unitAt(flat.text, m.index + m[0].length);
      if (!unit || (!m[2] && !isDistinct(unit.tokens[0].form))) continue;
      out.push({
        flat,
        start: m.index,
        number: m[1],
        value: toNumber(m[1]),
        joined: !m[2],
        unit,
      });
    }
  cache.set(root, out);
  return out;
}
