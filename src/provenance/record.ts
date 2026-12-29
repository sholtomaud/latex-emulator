/**
 * What a document's versions can prove (ADR 0060): their timestamps and
 * deposits. Pure.
 */
import { itemId } from '../archive/item.ts';
import type { ArchiveItem } from '../archive/item.ts';
import { parseDetails } from './details.ts';
import type { Details } from './details.ts';
import type { TimestampProof } from './timestamp.ts';

export interface Deposit {
  id: number;
  sandbox: boolean;
  doi: string;
  /** The DOI of the paper, whatever its version. */
  conceptDoi: string;
  url: string;
  bucket: string;
  published: boolean;
  /** When it was made, then when it was published. */
  at: number;
  /** The names of the files sent. */
  files: string[];
}

export interface VersionProof {
  timestamp?: TimestampProof;
  deposit?: Deposit;
  /** The version as an Internet Archive item (ADR 0061). */
  archive?: ArchiveItem;
}

export interface ProvenanceRecord {
  documentId: string;
  /** By version id. */
  versions: Record<string, VersionProof>;
  /** What the author last told a repository. */
  details?: Details;
  updatedAt: number;
}

/** What the preprint footer says besides the version's own facts. */
export interface StampProof {
  doi?: string;
  timestampedAt?: number;
}

/** A trial deposit's DOI leads nowhere, so it isn't printed. */
export function stampProof(proof: VersionProof | undefined): StampProof {
  const { timestamp, deposit } = proof ?? {};
  return {
    ...(deposit && !deposit.sandbox && deposit.doi ? { doi: deposit.doi } : {}),
    ...(timestamp ? { timestampedAt: timestamp.at } : {}),
  };
}

/** The deposit the next version continues: the last one published. */
export const lastPublished = (
  record: ProvenanceRecord | null,
  sandbox: boolean
): Deposit | undefined =>
  Object.values(record?.versions ?? {})
    .map((v) => v.deposit)
    .filter((d) => d?.published && d.sandbox === sandbox)
    .sort((a, b) => b!.at - a!.at)[0];

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** A web address on Zenodo, or '': a backup is untrusted (AGENTS.md §9). */
const zenodoUrl = (v: unknown) =>
  isStr(v) && /^https:\/\/(sandbox\.)?zenodo\.org\//.test(v) ? v : '';

function parseTimestamp(v: unknown): TimestampProof | undefined {
  if (!isObj(v) || !isStr(v.authority) || !isNum(v.at) || !isStr(v.reply))
    return undefined;
  return {
    authority: v.authority,
    at: v.at,
    reply: v.reply,
    ...(isStr(v.chain) ? { chain: v.chain } : {}),
  };
}

function parseDeposit(v: unknown): Deposit | undefined {
  if (!isObj(v) || !isNum(v.id) || !isStr(v.doi) || !isNum(v.at))
    return undefined;
  return {
    id: v.id,
    sandbox: v.sandbox === true,
    doi: v.doi,
    conceptDoi: isStr(v.conceptDoi) ? v.conceptDoi : '',
    url: zenodoUrl(v.url),
    bucket: zenodoUrl(v.bucket),
    published: v.published === true,
    at: v.at,
    files: Array.isArray(v.files) ? v.files.filter(isStr) : [],
  };
}

function parseArchive(v: unknown): ArchiveItem | undefined {
  if (!isObj(v) || !isNum(v.at)) return undefined;
  const id = itemId(v.id);
  const same = Array.isArray(v.same) ? v.same.filter(isStr) : [];
  return id ? { id, at: v.at, same } : undefined;
}

/** A record from storage or a backup; proofs that can't be read are left out. */
export function parseProvenance(v: unknown): ProvenanceRecord | null {
  if (!isObj(v) || !isStr(v.documentId) || !isObj(v.versions)) return null;
  const versions: ProvenanceRecord['versions'] = {};
  for (const [id, proof] of Object.entries(v.versions)) {
    if (!isObj(proof)) continue;
    const timestamp = parseTimestamp(proof.timestamp);
    const deposit = parseDeposit(proof.deposit);
    const archive = parseArchive(proof.archive);
    versions[id] = {
      ...(timestamp ? { timestamp } : {}),
      ...(deposit ? { deposit } : {}),
      ...(archive ? { archive } : {}),
    };
  }
  const details = parseDetails(v.details);
  return {
    documentId: v.documentId,
    versions,
    ...(details ? { details } : {}),
    updatedAt: isNum(v.updatedAt) ? v.updatedAt : 0,
  };
}
