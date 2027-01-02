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

/**
 * The databases a hosted app may keep in the browser (ADR 0102): what is the
 * author's and not the paper's. Each falls back to memory, as do those left
 * out: the paper is the host's.
 */
const KEPT = [
  'latex-emulator-assistant',
  'latex-emulator-shared-notes',
  'latex-emulator-styles',
  'latex-emulator-extensions',
  'latex-emulator-agents',
];

/**
 * indexedDB, but only for those, under names that start with `prefix`: the
 * app published on the same origin has its own, perhaps of another version.
 */
export class HostedDatabases {
  #real: Pick<IDBFactory, 'open'>;
  #prefix: string;

  constructor(real: Pick<IDBFactory, 'open'>, prefix: string) {
    this.#real = real;
    this.#prefix = prefix;
  }

  open(name: string, version?: number): IDBOpenDBRequest {
    if (!KEPT.includes(name))
      throw new Error(`${name} isn’t kept in a hosted app.`);
    return this.#real.open(this.#prefix + name, version);
  }
}
