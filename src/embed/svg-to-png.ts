import { svgInfo } from '../images/svg.ts';
import { rasterSize, withResolution } from './png.ts';

/** An SVG figure as a PNG pdflatex sets at the same size (browser only). */
export async function svgToPng(svg: Blob): Promise<Blob> {
  const text = await svg.text();
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const info = svgInfo(text);
    const { width, height, dpi } = rasterSize({
      widthBp: info?.widthBp ?? img.naturalWidth * 0.75,
      heightBp: info?.heightBp ?? img.naturalHeight * 0.75,
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('this browser gave no canvas');
    ctx.drawImage(img, 0, 0, width, height);
    const png = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png')
    );
    if (!png) throw new Error('the browser could not encode it');
    const bytes = withResolution(new Uint8Array(await png.arrayBuffer()), dpi);
    return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
