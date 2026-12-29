import type { OpportunityKind } from '../feed.ts';

/**
 * What a call is, from its title: the sources don't say. A call that names
 * nothing is a grant.
 */
export function kindOf(title: string): OpportunityKind {
  if (/\b(?:scholarships?|studentships?|doctoral networks?)\b/i.test(title))
    return 'scholarship';
  if (/\bfellowships?\b|\bpost-?doctoral\b/i.test(title)) return 'fellowship';
  if (/\b(?:prizes?|challenge competition)\b/i.test(title)) return 'prize';
  return 'grant';
}
