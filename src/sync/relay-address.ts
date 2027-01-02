import { readPref } from '../util/browser-prefs.ts';

/**
 * Where paired devices meet (ADR 0103): for each site the app runs on, the
 * address of relay/worker.ts that answers it (ORIGINS in
 * relay/wrangler.json). A copy of the app elsewhere has none, and doesn't
 * offer pairing. Each address is also in index.html's connect-src.
 */
export const RELAYS: Record<string, string> = {
  'https://sholtomaud.github.io':
    'wss://latex-emulator-relay.sholto-maud.workers.dev',
};

/** `local` is a relay on this computer, for tests and for trying it out. */
export function relayFor(origin: string, local: string): string {
  return /^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(local)
    ? local
    : (RELAYS[origin] ?? '');
}

export const relayAddress = (): string =>
  relayFor(window.location.origin, readPref('sync-relay') ?? '');
