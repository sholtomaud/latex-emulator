import type { Source } from './collect.ts';
import { federalRegister, govUk } from './consultations.ts';
import { euPortal } from './eu-portal.ts';
import { findATender } from './find-a-tender.ts';
import { grantsGov } from './grants-gov.ts';
import { ted } from './ted.ts';

/** Each published file, and the sources it is collected from. */
export const FEEDS: Record<string, Source[]> = {
  'grants.json': [grantsGov, euPortal],
  'tenders.json': [ted, findATender],
  'consultations.json': [federalRegister, govUk],
};
