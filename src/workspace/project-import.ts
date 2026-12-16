import { parse } from '../latex/parser/parser.ts';
import { analyzeDocument } from '../latex/document/structure.ts';
import type { ZipFile } from '../util/zip.ts';
import { readProject } from './folder-save.ts';
import type { OpenedProject, ProjectDirectory } from './folder-save.ts';

/**
 * Importing an Overleaf or Prism project export (ADR 0028). Both download a
 * project as a zip of its folder: the main .tex (usually main.tex), the
 * files it \inputs, figures and .bib files. Prism's "Export all projects"
 * puts one folder per project, with a `conversations/` folder of chat JSON
 * and an `export-errors.json` beside them. Each project is read the way an
 * opened folder is (ADR 0015 B), with its \input and \include files merged
 * into one document, and a short report of what couldn't come along.
 * Pure: the zip is already unpacked (util/zip.ts checks its paths).
 */

export interface ImportedProject extends OpenedProject {
  /** Unsupported commands, environments and the class, as words. */
  unsupported: string[];
}

export type ImportResult =
  { ok: true; projects: ImportedProject[] } | { ok: false; message: string };

/** Files that are never part of a project. */
const JUNK =
  /(^|\/)(__MACOSX|conversations)\/|(^|\/)(\.DS_Store|export-errors\.json|Thumbs\.db)$/;
/** Nesting allowed above a project: archive folder, then a folder per project. */
const MAX_DEPTH = 3;

const archiveBase = (fileName: string) =>
  (fileName.split(/[\\/]/).pop() ?? '').replace(/\.zip$/i, '').trim() ||
  'Imported project';

/**
 * The project folders in an archive: a folder with a .tex file at its top
 * level is a project; otherwise each of its subfolders is looked at.
 */
export function projectRoots(
  paths: readonly string[],
  archiveName: string
): { root: string; name: string }[] {
  const kept = paths.filter((p) => !JUNK.test(p));
  const find = (
    prefix: string,
    name: string,
    depth: number
  ): { root: string; name: string }[] => {
    const below = kept
      .filter((p) => p.startsWith(prefix))
      .map((p) => p.slice(prefix.length));
    if (below.some((p) => !p.includes('/') && /\.tex$/i.test(p)))
      return [{ root: prefix, name }];
    if (depth >= MAX_DEPTH) return [];
    const dirs = [
      ...new Set(
        below.filter((p) => p.includes('/')).map((p) => p.split('/')[0])
      ),
    ].sort((a, b) => a.localeCompare(b));
    return dirs.flatMap((d) => find(`${prefix}${d}/`, d, depth + 1));
  };
  return find('', archiveBase(archiveName), 0);
}

/** A project folder inside an unpacked zip, read-only. */
function zipDirectory(
  files: readonly ZipFile[],
  root: string,
  name: string
): ProjectDirectory {
  const byPath = new Map(
    files
      .filter((f) => f.path.startsWith(root) && !JUNK.test(f.path))
      .map((f) => [f.path.slice(root.length), f.bytes])
  );
  return {
    name,
    async read(path) {
      return byPath.get(path) ?? null;
    },
    async write() {
      throw new Error('An imported zip is read-only.');
    },
    async list() {
      return [...byPath.keys()];
    },
  };
}

export async function readProjectZip(
  files: readonly ZipFile[],
  archiveName: string
): Promise<ImportResult> {
  const roots = projectRoots(
    files.map((f) => f.path),
    archiveName
  );
  if (!roots.length)
    return {
      ok: false,
      message: `${archiveName} has no LaTeX project in it (no .tex file).`,
    };
  const projects: ImportedProject[] = [];
  for (const { root, name } of roots) {
    const read = await readProject(zipDirectory(files, root, name), {
      inline: true,
    });
    // projectRoots only returns folders with a .tex file, so this holds.
    if (!read.ok) continue;
    projects.push({
      ...read.project,
      name,
      // An \input left in place names a missing file, reported as such.
      unsupported: unsupportedFeatures(read.project.source).filter(
        (u) => u !== '\\input' && u !== '\\include'
      ),
    });
  }
  return { ok: true, projects };
}

/** What the emulator doesn't support yet, each once, in source order. */
export function unsupportedFeatures(source: string): string[] {
  const { root, diagnostics } = parse(source);
  const all = [...diagnostics, ...analyzeDocument(root).diagnostics].sort(
    (a, b) => a.range.start - b.range.start
  );
  const found: string[] = [];
  for (const d of all) {
    let what: string | null = null;
    if (d.code === 'syntax/unknown-command')
      what = source.slice(d.range.start, d.range.end);
    else if (d.code === 'syntax/unknown-environment')
      what = `${/^The (.+) environment/.exec(d.message)?.[1]} environment`;
    else if (d.code === 'syntax/unsupported-class')
      what = `the ${/^The (.+) class/.exec(d.message)?.[1]} class`;
    if (what !== null && !found.includes(what)) found.push(what);
  }
  return found;
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** One paragraph: what was imported and what didn't come along. */
export function importReport(p: ImportedProject): string {
  const images = p.images.length
    ? ` with ${plural(p.images.length, 'image', 'images')}`
    : '';
  const parts = [`Imported “${p.name}” from ${p.texPath}${images}.`];
  if (p.inlined.length)
    parts.push(
      `Merged ${p.inlined.join(', ')} into it, since the emulator doesn’t support multi-file projects yet.`
    );
  if (p.missing.length) parts.push(`Not in the zip: ${p.missing.join(', ')}.`);
  if (p.unsupported.length)
    parts.push(
      `Not supported yet, shown as plain text: ${p.unsupported.join(', ')}.`
    );
  return parts.join(' ');
}
