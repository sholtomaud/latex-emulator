/**
 * Applies the policy and RAM-only mode before anything else runs (ADR
 * 0065): main.ts imports this first. Both work at the one place everything
 * passes through, so code added later can't forget them.
 */
import { guardFetch } from './guard.ts';
import { MemoryStorage } from './memory-storage.ts';
import { allowedOrigins } from './policy.ts';
import { HostedDatabases, PrefixedStorage } from '../hosted/hosted-name.ts';
import {
  blockedStore,
  hosted,
  keepsNothing,
  policy,
  ramOnly,
} from './policy-service.ts';

if (policy)
  window.fetch = guardFetch(window.fetch.bind(window), {
    page: location.href,
    origins: allowedOrigins(policy),
    organisation: policy.organisation,
    onBlocked: (host) => blockedStore.setState({ host }),
  });

if (keepsNothing) {
  const replace = (name: string, value: unknown) =>
    Object.defineProperty(window, name, { value, configurable: true });
  // Every store opens IndexedDB in its own file and keeps to memory when
  // it can't, so none can write to disk.
  let databases: object | undefined;
  let preferences: object = new MemoryStorage();
  // In another app (ADRs 0101 and 0102), how the panels are laid out, and
  // what is the author's own, are kept under that app's name. A RAM-only
  // tab keeps nothing.
  if (hosted !== null && !ramOnly)
    try {
      preferences = new PrefixedStorage(window.localStorage, `${hosted}:`);
      databases = new HostedDatabases(window.indexedDB, `${hosted}:`);
    } catch {
      // Blocked site data: in memory, then.
    }
  replace('indexedDB', databases);
  replace('localStorage', preferences);
  // Browsers write this one to disk too, to restore tabs.
  replace('sessionStorage', new MemoryStorage());
}
if (hosted !== null) document.documentElement.dataset.hosted = hosted;
