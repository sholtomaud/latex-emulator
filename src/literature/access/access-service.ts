/** The user's library settings, kept as a small preference (ADR 0059). */
import { Store } from '../../core/store.ts';
import { readPref, writePref } from '../../util/browser-prefs.ts';
import { indexKeys } from '../literature-service.ts';
import { NO_ACCESS, parseAccess } from './links.ts';
import type { Access } from './links.ts';
import { findOpenCopy } from './open-copy.ts';

const PREF = 'library-access';

function saved(): Access {
  try {
    const v = JSON.parse(readPref(PREF) ?? '{}') as Partial<Access>;
    const text = (s: unknown) => (typeof s === 'string' ? s : '');
    const parsed = parseAccess({
      resolver: text(v.resolver),
      proxy: text(v.proxy),
      email: text(v.email),
    });
    return parsed.ok ? parsed.access : NO_ACCESS;
  } catch {
    return NO_ACCESS;
  }
}

export const accessStore = new Store<Access>(saved());

/** The field that is wrong, or null once saved. */
export function setAccess(given: Access): keyof Access | null {
  const parsed = parseAccess(given);
  if (!parsed.ok) return parsed.field;
  writePref(PREF, JSON.stringify(parsed.access));
  accessStore.setState(parsed.access);
  return null;
}

export const openCopy = (doi: string) =>
  findOpenCopy(doi, {
    fetch: (url, init) => fetch(url, init),
    signal: AbortSignal.timeout(20_000),
    email: accessStore.getState().email,
    ...indexKeys(),
  });
