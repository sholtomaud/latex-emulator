import { graphicReferences } from '../images/references.ts';
import { resolvePreviewGraphic } from '../images/resolve.ts';
import { buildProject } from '../workspace/project.ts';

/**
 * The files of a host's document that pdflatex needs, by name (#124): the
 * app's project folder (ADR 0015) with main.tex, plus a PNG of each SVG
 * figure, which pdflatex can't read. The SVGs are kept beside them.
 */
export async function projectFiles(
  input: {
    source: string;
    bibFiles: Record<string, string>;
    images: Record<string, Blob>;
  },
  toPng: (svg: Blob) => Promise<Blob>
): Promise<Record<string, Blob>> {
  const out: Record<string, Blob> = {};
  const project = buildProject({
    name: 'main',
    source: input.source,
    bibFiles: input.bibFiles,
    images: [],
  });
  for (const { path, bytes } of project.files)
    out[path.slice(project.folder.length + 1)] = new Blob([
      bytes as Uint8Array<ArrayBuffer>,
    ]);
  return Object.assign(
    out,
    await figureFiles(input.source, input.images, toPng)
  );
}

/** The figures a document uses, with a PNG of each SVG. */
export async function figureFiles(
  source: string,
  images: Record<string, Blob>,
  toPng: (svg: Blob) => Promise<Blob>
): Promise<Record<string, Blob>> {
  const out: Record<string, Blob> = {};
  const { names, graphicsPath } = graphicReferences(source);
  const used = new Set<string>();
  for (const name of names) {
    const found = resolvePreviewGraphic(
      name,
      Object.keys(images),
      graphicsPath
    );
    if (found) used.add(found.name);
    if (found?.drawn) used.add(found.drawn);
  }
  for (const name of used) {
    const blob = images[name];
    out[name] = blob;
    const base = name.replace(/\.svg$/, '');
    if (base === name || images[`${base}.pdf`]) continue;
    try {
      out[`${base}.png`] = await toPng(blob);
    } catch (err) {
      throw new Error(
        `“${name}” could not be drawn as a PNG: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      );
    }
  }
  return out;
}
