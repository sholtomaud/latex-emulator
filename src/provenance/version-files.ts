/**
 * What goes to a repository with a version (ADR 0060): its exact .tex, the
 * cited part of its .bib files, its timestamp, and the whole project in a
 * zip when figures are needed to compile it. Pure.
 */
import { graphicReferences } from '../images/references.ts';
import { resolveGraphic } from '../images/resolve.ts';
import { zip } from '../util/zip.ts';
import { buildProject } from '../workspace/project.ts';
import type { ProjectInput } from '../workspace/project.ts';
import { fromBase64 } from './bytes.ts';
import type { EvidenceFile, TimestampProof } from './timestamp.ts';

export async function versionFiles(
  /** "a-short-example-v1.0.0.tex" */
  fileName: string,
  input: ProjectInput,
  timestamp: TimestampProof | undefined,
  modified: Date
): Promise<EvidenceFile[]> {
  const { names, graphicsPath } = graphicReferences(input.source);
  const stored = input.images.map((i) => i.name);
  const used = new Set(
    names.map((name) => resolveGraphic(name, stored, graphicsPath))
  );
  const images = input.images.filter((i) => used.has(i.name));
  const project = buildProject({ ...input, images });
  const bibs = project.files
    .filter((f) => f.path.endsWith('.bib'))
    // Zenodo has no folders.
    .map((f) => ({ path: f.path.split('/').at(-1)!, bytes: f.bytes }));
  return [
    { path: fileName, bytes: new TextEncoder().encode(input.source) },
    ...bibs,
    ...(timestamp
      ? [{ path: `${fileName}.tsr`, bytes: fromBase64(timestamp.reply) }]
      : []),
    ...(images.length
      ? [
          {
            path: fileName.replace(/\.tex$/, '-project.zip'),
            bytes: await zip(project.files, modified),
          },
        ]
      : []),
  ];
}
