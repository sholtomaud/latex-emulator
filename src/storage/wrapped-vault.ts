/**
 * The vault's blob, encrypted on this device with a key that isn't kept
 * beside it (#105, ADR 0066): a passkey gives it (passkey.ts), or the
 * operating system's keychain does, through the bridge. A copy of the
 * browser's files alone opens nothing. Pure: storage and the key's source
 * are passed in.
 */
import type { VaultBackend } from './vault.ts';

export interface WrappedRow {
  /** Which key opens it. */
  id: string;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

export interface RowStore {
  get(): Promise<WrappedRow | undefined>;
  put(row: WrappedRow): Promise<void>;
  delete(): Promise<void>;
}

/** Gives 32 secret bytes. May ask the user; throws when it can't. */
export interface KeySource {
  create(): Promise<{ id: string; secret: Uint8Array<ArrayBuffer> }>;
  get(id: string): Promise<Uint8Array<ArrayBuffer>>;
}

/** The key can't be had now. Its message is for the user. */
export class KeyUnavailable extends Error {}

const utf8 = (s: string) => new TextEncoder().encode(s);

/** The source's secret is never the key itself, but what it is made from. */
async function keyFrom(secret: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', secret, 'HKDF', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(32),
      info: utf8('latex-emulator vault 1'),
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function wrappedBackend(
  kind: 'passkey' | 'keychain',
  rows: RowStore,
  source: KeySource
): VaultBackend {
  /** For the session, so that a save doesn't ask again. */
  let held: { id: string; key: CryptoKey } | null = null;

  const open = async (row: WrappedRow): Promise<string> => {
    const key =
      held?.id === row.id ? held.key : await keyFrom(await source.get(row.id));
    let plain: ArrayBuffer;
    try {
      plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: row.iv, additionalData: utf8(row.id) },
        key,
        row.data
      );
    } catch {
      throw new KeyUnavailable('That key doesn’t open the saved keys.');
    }
    held = { id: row.id, key };
    return new TextDecoder().decode(plain);
  };

  return {
    kind,
    async load() {
      const row = await rows.get();
      return row ? open(row) : null;
    },
    async save(text) {
      if (!held) {
        const row = await rows.get();
        // Never replace what this key can't open.
        if (row) await open(row);
        else {
          const { id, secret } = await source.create();
          held = { id, key: await keyFrom(secret) };
        }
      }
      const { id, key } = held!;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: utf8(id) },
        key,
        utf8(text)
      );
      await rows.put({ id, iv, data });
    },
    async clear() {
      held = null;
      await rows.delete();
    },
  };
}
