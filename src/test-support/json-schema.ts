/**
 * Test support: a small JSON Schema (draft 2020-12) checker for tests: the keywords the
 * studio's published schemas use, and no more. Vendored from gssk-studio's tests/unit/json-schema.ts: no new dependency (AGENTS.md §2). It
 * returns one message per failure, `<path>: <what>`, so a test can show them.
 */
type Schema = Record<string, unknown>;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v;
}

const KNOWN = new Set([
  '$schema',
  '$id',
  '$ref',
  '$defs',
  'title',
  'description',
  'type',
  'const',
  'enum',
  'pattern',
  'format',
  'minLength',
  'minimum',
  'exclusiveMinimum',
  'required',
  'properties',
  'additionalProperties',
  'items',
  'minItems',
  'uniqueItems',
  'examples',
]);

export function validate(root: Schema, value: unknown): string[] {
  const errors: string[] = [];
  const resolve = (ref: string): Schema => {
    const m = /^#\/\$defs\/(.+)$/.exec(ref);
    const defs = root.$defs as Record<string, Schema> | undefined;
    const s = m ? defs?.[m[1]!] : undefined;
    if (!s) throw new Error(`Unresolved $ref ${ref}`);
    return s;
  };
  const check = (s: Schema, v: unknown, path: string): void => {
    for (const k of Object.keys(s))
      if (!KNOWN.has(k)) throw new Error(`Unsupported keyword ${k}`);
    if (typeof s.$ref === 'string') check(resolve(s.$ref), v, path);
    if (s.type !== undefined) {
      const types = Array.isArray(s.type)
        ? (s.type as string[])
        : [s.type as string];
      const t = typeOf(v);
      if (!types.some((x) => x === t || (x === 'number' && t === 'integer'))) {
        errors.push(`${path}: expected ${types.join(' or ')}, got ${t}`);
        return;
      }
    }
    if ('const' in s && JSON.stringify(s.const) !== JSON.stringify(v)) {
      errors.push(`${path}: must be ${JSON.stringify(s.const)}`);
    }
    if (
      Array.isArray(s.enum) &&
      !s.enum.some((e) => JSON.stringify(e) === JSON.stringify(v))
    ) {
      errors.push(`${path}: must be one of ${JSON.stringify(s.enum)}`);
    }
    if (typeof v === 'string') {
      if (
        typeof s.pattern === 'string' &&
        !new RegExp(s.pattern, 'u').test(v)
      ) {
        errors.push(`${path}: does not match ${s.pattern}`);
      }
      if (typeof s.minLength === 'number' && v.length < s.minLength) {
        errors.push(`${path}: shorter than ${s.minLength}`);
      }
      if (s.format === 'date-time' && Number.isNaN(Date.parse(v))) {
        errors.push(`${path}: not a date-time`);
      }
    }
    if (typeof v === 'number') {
      if (typeof s.minimum === 'number' && v < s.minimum)
        errors.push(`${path}: below ${s.minimum}`);
      if (typeof s.exclusiveMinimum === 'number' && v <= s.exclusiveMinimum) {
        errors.push(`${path}: not above ${s.exclusiveMinimum}`);
      }
    }
    if (Array.isArray(v)) {
      if (typeof s.minItems === 'number' && v.length < s.minItems) {
        errors.push(`${path}: fewer than ${s.minItems} items`);
      }
      if (
        s.uniqueItems === true &&
        new Set(v.map((x) => JSON.stringify(x))).size !== v.length
      ) {
        errors.push(`${path}: items are not unique`);
      }
      if (isObj(s.items))
        v.forEach((x, i) => check(s.items as Schema, x, `${path}/${i}`));
    }
    if (isObj(v)) {
      const props = (s.properties ?? {}) as Record<string, Schema>;
      for (const r of (s.required ?? []) as string[]) {
        if (!(r in v)) errors.push(`${path}: missing required ${r}`);
      }
      for (const [k, x] of Object.entries(v)) {
        if (props[k]) check(props[k], x, `${path}/${k}`);
        else if (s.additionalProperties === false)
          errors.push(`${path}: unexpected ${k}`);
        else if (isObj(s.additionalProperties))
          check(s.additionalProperties, x, `${path}/${k}`);
      }
    }
  };
  check(root, value, '');
  return errors;
}
