import { imageInfo } from '../images/header.ts';
import type { ImageInfo } from '../images/header.ts';

/**
 * Images handed to <latex-document> by its host (ADR 0032), as blobs by
 * name. Each blob's header is read once (pdfTeX's natural size) and gets
 * one blob: URL, kept while the host keeps giving that blob and revoked
 * once it doesn't. Files pdflatex can't include are left out, so the
 * renderer reports them as missing.
 */
export class EmbedImages {
  private seen = new Map<Blob, { url: string; info: ImageInfo | null }>();
  private create: (blob: Blob) => string;
  private revoke: (url: string) => void;
  /** Settles when the last update asked for has finished. */
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    create: (blob: Blob) => string = (b) => URL.createObjectURL(b),
    revoke: (url: string) => void = (u) => URL.revokeObjectURL(u)
  ) {
    this.create = create;
    this.revoke = revoke;
  }

  /**
   * The renderer's `images` option for these files. Updates run one at a
   * time, in order: an earlier one finishing late would revoke the URLs of
   * the images that replaced its own.
   */
  update(
    files: Record<string, Blob>
  ): Promise<Record<string, { url: string; info: ImageInfo }>> {
    const result = this.last.then(() => this.read(files));
    this.last = result.catch(() => undefined);
    return result;
  }

  private async read(
    files: Record<string, Blob>
  ): Promise<Record<string, { url: string; info: ImageInfo }>> {
    const out: Record<string, { url: string; info: ImageInfo }> = {};
    const used = new Set<Blob>();
    for (const [name, blob] of Object.entries(files)) {
      used.add(blob);
      let entry = this.seen.get(blob);
      if (!entry) {
        const info = imageInfo(new Uint8Array(await blob.arrayBuffer()));
        entry = { url: info ? this.create(blob) : '', info };
        this.seen.set(blob, entry);
      }
      if (entry.info) out[name] = { url: entry.url, info: entry.info };
    }
    for (const [blob, entry] of this.seen) {
      if (used.has(blob)) continue;
      if (entry.url) this.revoke(entry.url);
      this.seen.delete(blob);
    }
    return out;
  }
}
