import { crc32 } from '../util/zip.ts';

/** Journals ask for 300 dpi or more. */
const DPI = 300;
/** Browsers refuse much larger canvases (16,384 px, less on phones). */
const MAX_PX = 8192;

/** Pixels for a figure of this size, and the whole dpi that gives it back. */
export function rasterSize(size: { widthBp: number; heightBp: number }): {
  width: number;
  height: number;
  dpi: number;
} {
  const longest = Math.max(size.widthBp, size.heightBp);
  // pdfTeX reads whole dots per inch (images/header.ts).
  const dpi = Math.max(1, Math.min(DPI, Math.floor((MAX_PX * 72) / longest)));
  const px = (bp: number) => Math.max(1, Math.round((bp * dpi) / 72));
  return { width: px(size.widthBp), height: px(size.heightBp), dpi };
}

/**
 * A canvas's PNG with its resolution written in, so pdflatex sets it at the
 * SVG's size: a pHYs chunk (pixels per metre) after IHDR, which is always
 * the first 33 bytes. Canvases write none.
 */
export function withResolution(png: Uint8Array, dpi: number): Uint8Array {
  const IHDR_END = 33;
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  const perMetre = Math.round(dpi / 0.0254);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1; // per metre
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, IHDR_END));
  out.set(chunk, IHDR_END);
  out.set(png.subarray(IHDR_END), IHDR_END + chunk.length);
  return out;
}
