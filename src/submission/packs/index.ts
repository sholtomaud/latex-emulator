import type { SubmissionPack } from '../pack.ts';
import { ACL } from './acl.ts';
import { ACM } from './acm.ts';
import { APA } from './apa.ts';
import { APS } from './aps.ts';
import { ELSEVIER } from './elsevier.ts';
import {
  ARC,
  ERC_B1,
  ERC_B2,
  NIH_BIOSKETCH,
  NIH_R01,
  NIH_R21,
  NSF,
  UKRI,
} from './grants.ts';
import { IEEE } from './ieee.ts';
import { ICLR, ICML, NEURIPS } from './openreview.ts';
import { LNCS } from './springer.ts';
import { TENDER } from './tender.ts';

/** The app's own submission packs (ADR 0047), in the order they are offered. */
export const PACKS: readonly SubmissionPack[] = [
  ELSEVIER,
  IEEE,
  ACM,
  APS,
  APA,
  ACL,
  ICML,
  ICLR,
  NEURIPS,
  LNCS,
  NIH_R01,
  NIH_R21,
  NIH_BIOSKETCH,
  NSF,
  ERC_B1,
  ERC_B2,
  UKRI,
  ARC,
  TENDER,
];

let extensions: () => readonly SubmissionPack[] = () => [];

/** Where to find the packs of the extensions that are on (ADR 0069). */
export function packsFrom(source: () => readonly SubmissionPack[]): void {
  extensions = source;
}

/** The app's packs and the extensions'. */
export const allPacks = (): SubmissionPack[] => [...PACKS, ...extensions()];

export const findPack = (id: string): SubmissionPack | undefined =>
  allPacks().find((p) => p.id === id);
