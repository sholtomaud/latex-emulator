/**
 * Hosted mode (#288, ADR 0101): the whole app in another app's iframe, with
 * the document kept by that app. The address asks for it (`?hosted=<name>`),
 * or the build made for hosts does. Pure.
 */

export const HOSTED = 'hosted';

/** The host's name, which its preferences are kept under; null when not hosted. */
export function hostedName(search: string, marked = false): string | null {
  const given = new URLSearchParams(search).get(HOSTED);
  if (given === null && !marked) return null;
  // A name we can't use is still hosted: the ordinary app would open the
  // user's own documents.
  return given && /^[a-z0-9][a-z0-9-]*$/.test(given) ? given : HOSTED;
}

type KeyValues = Pick<
  Storage,
  'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'
>;

/** localStorage's methods over the keys that start with `prefix`. */
export class PrefixedStorage {
  #real: KeyValues;
  #prefix: string;

  constructor(real: KeyValues, prefix: string) {
    this.#real = real;
    this.#prefix = prefix;
  }

  #keys(): string[] {
    const all = Array.from({ length: this.#real.length }, (_, i) =>
      this.#real.key(i)
    );
    return all.flatMap((k) =>
      k?.startsWith(this.#prefix) ? [k.slice(this.#prefix.length)] : []
    );
  }

  get length(): number {
    return this.#keys().length;
  }
  key(index: number): string | null {
    return this.#keys()[index] ?? null;
  }
  getItem(key: string): string | null {
    return this.#real.getItem(this.#prefix + key);
  }
  setItem(key: string, value: string): void {
    this.#real.setItem(this.#prefix + key, value);
  }
  removeItem(key: string): void {
    this.#real.removeItem(this.#prefix + key);
  }
  clear(): void {
    for (const key of this.#keys()) this.removeItem(key);
  }
}
