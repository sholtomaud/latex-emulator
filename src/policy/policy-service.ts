/**
 * This copy's policy, read once from the page (ADR 0065), and whether this
 * tab is RAM-only. boot.ts applies both before the app loads. Null: no
 * policy, as on the published site. Browser wiring, covered by e2e.
 */
import { Store } from '../core/store.ts';
import { POLICY_ID, readPolicyBlock } from './html.ts';
import { asksForRamOnly } from './ram-only.ts';

const block = globalThis.document?.getElementById(POLICY_ID);

export const policy = block ? readPolicyBlock(block.textContent ?? '') : null;

export const ramOnly = asksForRamOnly(
  globalThis.location?.search ?? '',
  policy
);

/** The last request the policy refused, for the privacy bar. */
export const blockedStore = new Store<{ host: string }>({ host: '' });
