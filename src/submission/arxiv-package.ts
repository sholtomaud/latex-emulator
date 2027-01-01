import {
  bibliographyFiles,
  scanCitations,
  styleName,
} from '../render/bibliography.ts';
import { graphicReferences } from '../images/references.ts';
import { resolveGraphic } from '../images/resolve.ts';
import { runBibtex } from '../latex/bibtex/bibtex.ts';
import { analyzeDocument } from '../latex/document/structure.ts';
import { parse } from '../latex/parser/parser.ts';
import { withOldKeys } from '../references/old-keys.ts';
import { buildProject } from '../workspace/project.ts';
import type { ProjectInput } from '../workspace/project.ts';
import type { ZipFile } from '../util/zip.ts';

/**
 * A document as the package arXiv wants (ADR 0037): the .tex at the root,
 * its bibliography already run (a .bbl with the .tex's name, which arXiv
 * then uses as it is), only the figures it uses, and a 00README.json that
 * names the main file and pdflatex. Compiled in CI by
 * scripts/check-projects.sh, which also compares each .bbl with real
 * bibtex's. Pure.
 *
 * The rules are from https://info.arxiv.org/help/submit_tex.html and
 * https://info.arxiv.org/help/00README.html (read December 2026).
 */

export interface ArxivInput extends ProjectInput {
  /** The .bst styles the app ships, by name. */
  bstStyles: Record<string, string>;
}

export interface ArxivPackage {
  /** "a-short-example-arxiv.zip" */
  fileName: string;
  files: ZipFile[];
  /**
   * How the references travel: run already ('bbl'), as .bib files for arXiv
   * to run bibtex on, because the app doesn't have the style ('bib'), or
   * not at all ('none': none needed, or no listed .bib file was found).
   */
  bibliography: 'bbl' | 'bib' | 'none';
  /** The document's Images that nothing includes, so left out. */
  unusedImages: string[];
}

export function buildArxivPackage(input: ArxivInput): ArxivPackage {
  const { names, graphicsPath } = graphicReferences(input.source);
  const stored = input.images.map((i) => i.name);
  const used = new Set(
    names.map((name) => resolveGraphic(name, stored, graphicsPath))
  );
  const project = buildProject({
    ...input,
    images: input.images.filter((i) => used.has(i.name)),
  });
  const encode = (s: string) => new TextEncoder().encode(s);
  // arXiv compiles from the package's root, so there is no folder.
  const files = project.files.map((f) => ({
    path: f.path.slice(project.folder.length + 1),
    bytes: f.bytes,
  }));
  const main = files.shift()!;
  const bbl = runBibliography(input);
  const isBib = (f: ZipFile) => f.path.endsWith('.bib');
  const bibs = files.filter(isBib);
  const rest = files.filter((f) => !isBib(f));
  const readme = {
    spec_version: 1,
    process: { compiler: 'pdflatex' },
    sources: [{ filename: main.path, usage: 'toplevel' }],
  };
  return {
    fileName: `${project.folder}-arxiv.zip`,
    files: [
      main,
      ...(bbl === null
        ? bibs
        : [{ path: `${project.folder}.bbl`, bytes: encode(bbl) }]),
      ...rest,
      {
        path: '00README.json',
        bytes: encode(`${JSON.stringify(readme, null, 2)}\n`),
      },
    ],
    bibliography: bbl !== null ? 'bbl' : bibs.length ? 'bib' : 'none',
    unusedImages: stored.filter((name) => !used.has(name)).sort(),
  };
}

/**
 * The same package for another venue (ADR 0047), without arXiv's
 * 00README.json; Elsevier wants the highlights as an editable file whose
 * name includes "Highlights".
 */
export function buildVenuePackage(
  input: ArxivInput,
  venue: string,
  highlights: string[] = []
): ArxivPackage {
  const pack = buildArxivPackage(input);
  const files = pack.files.filter((f) => f.path !== '00README.json');
  if (highlights.length)
    files.push({
      path: 'Highlights.txt',
      bytes: new TextEncoder().encode(
        `${highlights.map((h) => `• ${h}`).join('\n')}\n`
      ),
    });
  return {
    ...pack,
    fileName: pack.fileName.replace(/arxiv\.zip$/, `${venue}.zip`),
    files,
  };
}

/** What bibtex would write for the document, or null when it can't be run. */
function runBibliography(input: ArxivInput): string | null {
  const { body, documentClass } = analyzeDocument(parse(input.source).root);
  const scan = scanCitations(body, documentClass);
  const bst = input.bstStyles[styleName(scan) ?? ''];
  const sources = bibliographyFiles(input.source)
    .map((name) => input.bibFiles[name])
    .filter((source) => source !== undefined);
  if (!bst || !sources.length) return null;
  if (scan.classBib) sources.push(scan.classBib);
  const bib = withOldKeys(sources.join('\n'), scan.keys);
  return runBibtex({ bst, bib, citations: scan.keys }).bbl;
}
