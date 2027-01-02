/**
 * This copy's policy, read once from the page (ADR 0065), and whether this
 * tab is RAM-only. boot.ts applies both before the app loads. Null: no
 * policy, as on the published site. Browser wiring, covered by e2e.
 */
import { Store } from '../core/store.ts';
import { POLICY_ID, readPolicyBlock } from './html.ts';
import { asksForRamOnly } from './ram-only.ts';
import { hostedName } from '../hosted/hosted-name.ts';

const block = globalThis.document?.getElementById(POLICY_ID);

export const policy = block ? readPolicyBlock(block.textContent ?? '') : null;

export const ramOnly = asksForRamOnly(
  globalThis.location?.search ?? '',
  policy
);

/** The app around this one, which keeps the document (ADR 0101), or null. */
export const hosted = hostedName(
  globalThis.location?.search ?? '',
  globalThis.document?.documentElement.hasAttribute('data-hosted')
);

/** This page writes no document and no secret to the browser (boot.ts). */
export const keepsNothing = ramOnly || hosted !== null;

/** The last request the policy refused, for the privacy bar. */
export const blockedStore = new Store<{ host: string }>({ host: '' });
