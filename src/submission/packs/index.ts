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
import { ICLR, ICML, NEURIPS, TMLR } from './openreview.ts';
import { LNCS } from './springer.ts';
import { TENDER } from './tender.ts';

/** Every submission pack (ADR 0047), in the order they are offered. */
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
  TMLR,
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

export const findPack = (id: string): SubmissionPack | undefined =>
  PACKS.find((p) => p.id === id);
