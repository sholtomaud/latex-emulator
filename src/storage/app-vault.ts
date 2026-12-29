/**
 * The app's one vault (vault.ts): the browser's password manager where
 * there is one, else encrypted on this device (secret-store.ts, in its own
 * IndexedDB database). Covered by e2e, like the other browser wiring.
 */
import { Vault, encryptedBackend } from './vault.ts';
import { passwordManagerBackend } from './password-manager.ts';
import { SecretStore } from './secret-store.ts';
import { secretDb } from './secret-db.ts';
import { ramOnly } from '../policy/policy-service.ts';

// RAM-only (ADR 0065): nothing is remembered, by the browser either.
export const appVault = new Vault(
  ramOnly
    ? null
    : (passwordManagerBackend() ??
        (globalThis.crypto?.subtle && globalThis.indexedDB
          ? encryptedBackend(new SecretStore(secretDb, crypto.subtle))
          : null))
);
