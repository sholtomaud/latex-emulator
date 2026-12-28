import type { SubmissionPack } from '../pack.ts';
import { ELSEVIER } from './elsevier.ts';
import { ICLR, ICML, NEURIPS, TMLR } from './openreview.ts';

/** Every submission pack (ADR 0047), in the order they are offered. */
export const PACKS: readonly SubmissionPack[] = [
  ELSEVIER,
  ICML,
  ICLR,
  NEURIPS,
  TMLR,
];

export const findPack = (id: string): SubmissionPack | undefined =>
  PACKS.find((p) => p.id === id);
