/**
 * The app's one vault (vault.ts) and where it keeps things: the browser's
 * password manager where there is one, else encrypted on this device
 * (secret-store.ts, in its own IndexedDB database). The user can have them
 * locked with a passkey or by the system's keychain instead (ADR 0066).
 * Covered by e2e, like the other browser wiring.
 */
import { Vault, encryptedBackend } from './vault.ts';
import type { VaultBackend } from './vault.ts';
import { passwordManagerBackend } from './password-manager.ts';
import { passkeySource } from './passkey.ts';
import { SecretStore } from './secret-store.ts';
import { secretDb, wrappedRow } from './secret-db.ts';
import { KeyUnavailable, wrappedBackend } from './wrapped-vault.ts';
import { keepsNothing } from '../policy/policy-service.ts';
import { readPref, writePref } from '../util/browser-prefs.ts';

export type VaultKind = VaultBackend['kind'];

const PREF = 'vault';
const stored =
  !keepsNothing && globalThis.crypto?.subtle && globalThis.indexedDB
    ? new SecretStore(secretDb, crypto.subtle)
    : null;

/** The bridge asks the keychain; bridge-service.ts sets this. */
export const keychainLink: {
  key: (create: boolean) => Promise<string | null>;
} = {
  key: async () => {
    throw new Error('The bridge isn’t connected.');
  },
};

async function keychainKey(create: boolean): Promise<Uint8Array<ArrayBuffer>> {
  let key: string | null;
  try {
    key = await keychainLink.key(create);
  } catch (e) {
    throw new KeyUnavailable(
      `The keychain can’t be reached. ${e instanceof Error ? e.message : ''}`.trim()
    );
  }
  if (!key)
    throw new KeyUnavailable('The key isn’t in this computer’s keychain.');
  return Uint8Array.from(atob(key), (c) => c.charCodeAt(0));
}

/** What the app uses unless told otherwise. */
const usual = (): VaultBackend | null =>
  keepsNothing
    ? null // RAM-only (ADR 0065): the browser remembers nothing either.
    : (passwordManagerBackend() ?? (stored ? encryptedBackend(stored) : null));

function backendFor(kind: string | null): VaultBackend | null {
  if (!stored) return usual();
  if (kind === 'passkey')
    return wrappedBackend(kind, wrappedRow(kind), passkeySource);
  if (kind === 'keychain')
    return wrappedBackend(kind, wrappedRow(kind), {
      create: async () => ({
        id: 'keychain',
        secret: await keychainKey(true),
      }),
      get: () => keychainKey(false),
    });
  return usual();
}

/** 'password-manager' or 'encrypted', whichever this browser has. */
export const usualKind: VaultKind | null = usual()?.kind ?? null;

export const appVault = new Vault(backendFor(readPref(PREF)));

/** Move every remembered secret. Rejects, with nothing changed, if it can't. */
export async function moveVault(kind: VaultKind): Promise<void> {
  await appVault.move(backendFor(kind)!);
  writePref(PREF, kind);
}

/** The passkey or the keychain's key is gone: forget what it locked. */
export async function startVaultOver(): Promise<void> {
  await appVault.startOver(usual()!);
  writePref(PREF, appVault.how ?? '');
}

/**
 * The bridge's token when the keychain locks the rest: it is what reaches
 * the keychain, so it can't be behind it.
 */
export const bridgeToken = {
  get: async (): Promise<string | null> =>
    (await stored?.get('bridge-token')) ?? null,
  put: async (token: string | null): Promise<void> =>
    token === null
      ? stored?.forget('bridge-token')
      : stored?.set('bridge-token', token, true),
};
