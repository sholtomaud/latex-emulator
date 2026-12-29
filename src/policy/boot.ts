/**
 * Applies the policy and RAM-only mode before anything else runs (ADR
 * 0065): main.ts imports this first. Both work at the one place everything
 * passes through, so code added later can't forget them.
 */
import { guardFetch } from './guard.ts';
import { MemoryStorage } from './memory-storage.ts';
import { allowedOrigins } from './policy.ts';
import { blockedStore, policy, ramOnly } from './policy-service.ts';

if (policy)
  window.fetch = guardFetch(window.fetch.bind(window), {
    page: location.href,
    origins: allowedOrigins(policy),
    organisation: policy.organisation,
    onBlocked: (host) => blockedStore.setState({ host }),
  });

if (ramOnly) {
  const replace = (name: string, value: unknown) =>
    Object.defineProperty(window, name, { value, configurable: true });
  // Every store opens IndexedDB in its own file and keeps to memory when
  // it can't, so none can write to disk.
  replace('indexedDB', undefined);
  replace('localStorage', new MemoryStorage());
  // Browsers write this one to disk too, to restore tabs.
  replace('sessionStorage', new MemoryStorage());
}
