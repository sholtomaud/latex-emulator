/**
 * The accessibility report and web page in the browser (ADR 0046): the open
 * document, its pictures and their colours. Loaded when first asked for.
 */
import { imageInfo } from '../images/header.ts';
import { exportOf } from '../docx/docx-service.ts';
import { renderDocument } from '../render/render-document.ts';
import { documentStore } from '../store/document-store.ts';
import { downloadText } from '../util/download.ts';
import { fileNameFor } from '../workspace/names.ts';
import { accessChecks } from './checks.ts';
import type { AccessFinding } from './checks.ts';
import { faintColours } from './contrast.ts';
import type { FaintColour } from './contrast.ts';
import { accessibleHtml } from './html.ts';

/** A picture is looked at no larger than this, which keeps its colours. */
const SAMPLE_PX = 400;

/** Without smoothing: blending would make colours that aren't there. */
async function pixels(blob: Blob): Promise<Uint8ClampedArray> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, SAMPLE_PX / Math.max(bitmap.width, bitmap.height));
  const [w, h] = [bitmap.width, bitmap.height].map((n) =>
    Math.max(1, Math.round(n * scale))
  );
  const canvas = new OffscreenCanvas(w, h).getContext('2d')!;
  canvas.imageSmoothingEnabled = false;
  canvas.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.getImageData(0, 0, w, h).data;
}

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

export async function accessReport(): Promise<{
  findings: AccessFinding[];
  download: () => void;
}> {
  const input = await exportOf(documentStore.getState().source);
  const files = input.images.flatMap(({ name, bytes }) => {
    const info = imageInfo(bytes);
    return info ? [{ name, bytes, info }] : [];
  });
  const result = renderDocument(input.source, {
    sources: true,
    today: input.now,
    bibFiles: input.bibFiles,
    bstStyles: input.bstStyles,
    lstLanguages: input.lstLanguages,
    images: Object.fromEntries(
      files.map(({ name, info }) => [name, { url: name, info }])
    ),
  });
  const faint: Record<string, FaintColour[]> = {};
  const images: Record<string, string> = {};
  for (const { name, bytes, info } of files) {
    if (info.type === 'pdf' || !result.graphics.used.includes(name)) continue;
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
      type: `image/${info.type}`,
    });
    images[name] = await dataUrl(blob);
    try {
      faint[name] = faintColours(await pixels(blob)) ?? [];
    } catch {
      // A picture the browser can't decode isn't drawn either.
    }
  }
  return {
    findings: accessChecks(result.tree, faint),
    download: () =>
      downloadText(
        fileNameFor(input.name, '.html'),
        accessibleHtml({
          tree: result.tree,
          title: result.title || input.name,
          lang: 'en',
          images,
        }),
        'text/html'
      ),
  };
}
