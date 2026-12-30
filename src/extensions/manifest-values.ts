/** Reading a manifest's values, with problems in words. Pure. */

/** What is wrong with a manifest or a package, for whoever wrote it. */
export class ManifestError extends Error {}

export function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new ManifestError(`${what} must be an object.`);
  return value as Record<string, unknown>;
}

/** Text of at most `max` characters; empty only where that is allowed. */
export function line(
  value: unknown,
  what: string,
  max: number,
  empty = false
): string {
  if (typeof value !== 'string')
    throw new ManifestError(`${what} must be text.`);
  const text = value.trim();
  if (!text && !empty) throw new ManifestError(`${what} is missing.`);
  if (text.length > max)
    throw new ManifestError(`${what} must be at most ${max} characters.`);
  return text;
}

export function items(value: unknown, what: string, max: number): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError(`${what} must be a list.`);
  if (value.length > max)
    throw new ManifestError(`${what} must have at most ${max} items.`);
  return value;
}
