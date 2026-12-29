import type { Opportunity } from '../feeds/feed.ts';

/**
 * The template (ADRs 0049 and 0072) an opportunity's application starts
 * from, or '' when none fits: a wrong template costs more than none. Pure.
 */
export function templateFor(o: Opportunity): string {
  if (o.kind === 'tender') return 'tender';
  if (/^eu-portal:ERC-2027-(?:STG|COG|ADG|SYG)\b/i.test(o.id))
    return 'erc-2027-b1';
  if (/national science foundation/i.test(o.funder))
    return o.kind === 'grant' ? 'nsf' : '';
  if (/national institutes of health/i.test(o.funder)) {
    if (/\bR01\b/.test(o.title)) return 'nih-r01';
    if (/\bR(?:21|03)\b/.test(o.title)) return 'nih-r21';
  }
  return '';
}
