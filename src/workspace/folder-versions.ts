import type { ProjectDirectory } from './folder-save.ts';
import { sha256Bytes } from './folder-save.ts';
import { compareVersions, parseVersion } from './versions.ts';

/**
 * Versions on disk (ADR 0015 B2). With a folder linked, each saved version
 * (ADR 0006) is written once to `versions/<tex name>-v<version>.tex` and
 * listed in `versions/versions.json` with its date, SHA-256 and label. The
 * working .tex keeps its name. Labels change, so they live in the index and
 * a relabel never renames a file. A version file is never overwritten: if
 * the folder holds a different text under that name, it is left alone.
 * Pure over the ProjectDirectory interface.
 */

export const VERSION_DIR = 'versions';
export const VERSION_INDEX = `${VERSION_DIR}/versions.json`;

/** A version as the folder carries it (VersionRecord without the ids). */
export interface FolderVersion {
  version: string;
  createdAt: number;
  /** SHA-256 of the UTF-8 source, lower-case hex. */
  sha256: string;
  source: string;
  label?: string;
}

/** One line of versions.json. `file` is relative to `versions/`. */
export interface VersionIndexEntry {
  version: string;
  file: string;
  /** ISO 8601. */
  created: string;
  sha256: string;
  label?: string;
}

export interface VersionsSaveResult {
  /** Version files written by this save. */
  written: string[];
  /** Version files already in the folder with other text: left as they are. */
  kept: string[];
}

const stem = (texPath: string) =>
  (texPath.split('/').at(-1) ?? texPath).replace(/\.tex$/i, '');

const fileName = (texPath: string, version: string) =>
  `${stem(texPath)}-v${version}.tex`;

/** Where a version of the .tex at `texPath` is kept in the folder. */
export function versionPath(texPath: string, version: string): string {
  return `${VERSION_DIR}/${fileName(texPath, version)}`;
}

const HEX64 = /^[0-9a-f]{64}$/;
/** A plain file name inside versions/: no folders, no `..`, not hidden. */
const SAFE_FILE = /^[^/\\]+\.tex$/i;

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** The entries of a versions.json; anything unreadable is dropped. */
export function parseVersionIndex(text: string): VersionIndexEntry[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  if (!isRecord(data) || !Array.isArray(data.versions)) return [];
  const entries: VersionIndexEntry[] = [];
  for (const e of data.versions) {
    if (!isRecord(e)) continue;
    const { version, file, created, sha256, label } = e;
    if (typeof version !== 'string' || !parseVersion(version)) continue;
    if (typeof file !== 'string' || !SAFE_FILE.test(file)) continue;
    if (file.startsWith('.')) continue;
    if (typeof sha256 !== 'string' || !HEX64.test(sha256)) continue;
    entries.push({
      version,
      file,
      created: typeof created === 'string' ? created : '',
      sha256,
      ...(typeof label === 'string' && label ? { label } : {}),
    });
  }
  return entries;
}

const encode = (s: string) => new TextEncoder().encode(s);
const decode = (b: Uint8Array) => new TextDecoder().decode(b);

async function readIndex(dir: ProjectDirectory): Promise<VersionIndexEntry[]> {
  const bytes = await dir.read(VERSION_INDEX);
  return bytes ? parseVersionIndex(decode(bytes)) : [];
}

/**
 * Write the versions the folder lacks, then the index. The index keeps
 * entries for versions this browser doesn't have (saved from another
 * machine), and is rewritten only when it changed.
 */
export async function saveVersions(
  dir: ProjectDirectory,
  texPath: string,
  versions: FolderVersion[]
): Promise<VersionsSaveResult> {
  const result: VersionsSaveResult = { written: [], kept: [] };
  if (!versions.length) return result;
  const ours = new Map<string, VersionIndexEntry>();
  for (const v of versions) {
    const path = versionPath(texPath, v.version);
    const bytes = encode(v.source);
    const there = await dir.read(path);
    if (!there) {
      await dir.write(path, bytes);
      result.written.push(path);
    } else if ((await sha256Bytes(there)) !== v.sha256) {
      result.kept.push(path);
      continue;
    }
    ours.set(v.version, {
      version: v.version,
      file: fileName(texPath, v.version),
      created: new Date(v.createdAt).toISOString(),
      sha256: v.sha256,
      ...(v.label ? { label: v.label } : {}),
    });
  }
  const kept = new Set(result.kept.map((p) => p.slice(VERSION_DIR.length + 1)));
  const old = await dir.read(VERSION_INDEX);
  const theirs = (old ? parseVersionIndex(decode(old)) : []).filter(
    (e) => !ours.has(e.version) && !kept.has(e.file)
  );
  const entries = [...ours.values(), ...theirs].sort((a, b) =>
    compareVersions(b.version, a.version)
  );
  const json = `${JSON.stringify({ format: 1, document: texPath, versions: entries }, null, 2)}\n`;
  if (!old || decode(old) !== json)
    await dir.write(VERSION_INDEX, encode(json));
  return result;
}

/**
 * The versions a folder's index lists, each checked against its SHA-256.
 * A missing or altered file is reported in `rejected` and not returned.
 */
export async function readVersions(
  dir: ProjectDirectory
): Promise<{ versions: FolderVersion[]; rejected: string[] }> {
  const versions: FolderVersion[] = [];
  const rejected: string[] = [];
  for (const e of await readIndex(dir)) {
    const path = `${VERSION_DIR}/${e.file}`;
    const bytes = await dir.read(path);
    if (!bytes) {
      rejected.push(`${path} is missing`);
      continue;
    }
    if ((await sha256Bytes(bytes)) !== e.sha256) {
      rejected.push(`${path} doesn’t match its SHA-256`);
      continue;
    }
    const createdAt = Date.parse(e.created);
    versions.push({
      version: e.version,
      createdAt: Number.isNaN(createdAt) ? 0 : createdAt,
      sha256: e.sha256,
      source: decode(bytes),
      ...(e.label ? { label: e.label } : {}),
    });
  }
  return { versions, rejected };
}
