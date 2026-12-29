import type { Source } from './collect.ts';
import { grantsGov } from './grants-gov.ts';

/** Each published file, and the sources it is collected from. */
export const FEEDS: Record<string, Source[]> = {
  'grants.json': [grantsGov],
};
