/**
 * Requests a policy doesn't allow, refused before they are sent (ADR 0065).
 * The page's CSP blocks them too, but then a feature can only say that it
 * couldn't reach the server; this says why. Pure: fetch is passed in.
 */
import { isAllowed } from './policy.ts';

export class NotAllowed extends Error {}

export interface GuardOptions {
  /** The page's address. */
  page: string;
  origins: readonly string[];
  organisation: string;
  /** Told the host of each request refused. */
  onBlocked: (host: string) => void;
}

export function guardFetch(
  fetch: typeof globalThis.fetch,
  { page, origins, organisation, onBlocked }: GuardOptions
): typeof globalThis.fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, page);
    if (
      url.origin === new URL(page).origin ||
      url.protocol === 'data:' ||
      isAllowed(url.href, origins)
    )
      return fetch(input, init);
    onBlocked(url.host);
    throw new NotAllowed(
      `${organisation || 'This copy'}’s settings don’t allow requests to ${url.host}.`
    );
  };
}
