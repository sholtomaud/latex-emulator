/**
 * An extension as a file: a .zip with manifest.json and, if it has code,
 * main.js, in the zip or in one folder of it (ADR 0069). Pure.
 */
import { unzip } from '../util/zip.ts';
import { needsCode, readManifest } from './manifest.ts';
import type { ExtensionManifest } from './manifest.ts';
import { ManifestError } from './manifest-values.ts';

export interface ExtensionPackage {
  /** As it was written: what is stored, and read again on each start. */
  json: unknown;
  manifest: ExtensionManifest;
  code: string;
}

const MAX_BYTES = 5_000_000;

export function parseManifest(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ManifestError('Its manifest.json isn’t JSON.');
  }
}

/** The extension in a zip, or an Error with what is wrong with it. */
export async function readPackage(
  bytes: Uint8Array
): Promise<ExtensionPackage> {
  if (bytes.length > MAX_BYTES)
    throw new ManifestError('An extension can’t be larger than 5 MB.');
  const files = await unzip(bytes);
  const found = files.find((f) => /^(?:[^/]+\/)?manifest\.json$/.test(f.path));
  if (!found)
    throw new ManifestError('This isn’t an extension: no manifest.json.');
  const text = (b: Uint8Array) => new TextDecoder().decode(b);
  const json = parseManifest(text(found.bytes));
  const manifest = readManifest(json);
  const main = found.path.replace(/manifest\.json$/, 'main.js');
  const code = files.find((f) => f.path === main);
  if (needsCode(manifest) && !code)
    throw new ManifestError('Its main.js is missing.');
  return { json, manifest, code: code ? text(code.bytes) : '' };
}
