/**
 * The figures of the app around this one (#289, ADR 0101): a model's
 * diagram, a chart of a run. They are the host's, so they aren't in the
 * document's Images, but the preview draws them and everything made from a
 * document that uses one has it, as a file pdflatex and Word can read.
 */
import { Store } from '../core/store.ts';
import type { HostFigure } from '../embed/api.ts';
import { EmbedImages } from '../embed/embed-images.ts';
import { figureFiles } from '../embed/project-files.ts';
import { svgToPng } from '../embed/svg-to-png.ts';
import type { PreviewImageInfo } from '../images/header.ts';

interface HostFiguresState {
  /** Those to offer the author. */
  figures: HostFigure[];
  /** Their files by name. */
  images: Record<string, Blob>;
  /** The same for the renderer. */
  drawn: Record<string, { url: string; info: PreviewImageInfo }>;
}

export const hostFigures = new Store<HostFiguresState>({
  figures: [],
  images: {},
  drawn: {},
});

const urls = new EmbedImages();

export async function setHostFigures(
  figures: HostFigure[],
  images: Record<string, Blob>
): Promise<void> {
  hostFigures.setState({ figures, images });
  const drawn = await urls.update(images);
  // Another set may have come meanwhile.
  if (hostFigures.getState().images === images) hostFigures.setState({ drawn });
}

/** The renderer's images with the host's; the document's own come first. */
export const withHostFigures = (
  own: Record<string, { url: string; info: PreviewImageInfo }>
) => ({ ...hostFigures.getState().drawn, ...own });

/** The document's image files with those of the host's that it uses. */
export async function withHostFiles(
  source: string,
  own: { name: string; bytes: Uint8Array }[]
): Promise<{ name: string; bytes: Uint8Array }[]> {
  const { images } = hostFigures.getState();
  if (!Object.keys(images).length) return own;
  const names = new Set(own.map((i) => i.name));
  const used = await figureFiles(source, images, svgToPng);
  const added = await Promise.all(
    Object.entries(used)
      .filter(([name]) => !names.has(name) && !name.endsWith('.svg'))
      .map(async ([name, blob]) => ({
        name,
        bytes: new Uint8Array(await blob.arrayBuffer()),
      }))
  );
  return [...own, ...added];
}
