/**
 * RAM-only mode (#68, ADR 0065): this tab keeps everything in memory. The
 * address asks for it (`?ram-only`), so it survives a reload and can be
 * bookmarked, or the policy asks for everyone.
 */
import type { Policy } from './policy.ts';

export const RAM_ONLY = 'ram-only';

export const asksForRamOnly = (
  search: string,
  policy: Pick<Policy, 'storage'> | null
): boolean =>
  policy?.storage === 'memory' || new URLSearchParams(search).has(RAM_ONLY);
