import { readPref } from '../util/browser-prefs.ts';

/**
 * Where paired devices meet (ADR 0103): the address of relay/worker.ts
 * where it runs. Empty: nowhere yet, so the app doesn't offer pairing.
 * Setting it also means adding its host to index.html's connect-src.
 */
const RELAY = '';

/** The relay, or one on this computer, for tests and for trying it out. */
export function relayAddress(): string {
  const local = readPref('sync-relay') ?? '';
  return /^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(local)
    ? local
    : RELAY;
}
