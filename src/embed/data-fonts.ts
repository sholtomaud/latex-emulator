/**
 * Vite's library mode inlines every asset a stylesheet names, whatever
 * `assetsInlineLimit` says, so Monaco's codicon font arrives in monaco.css
 * as a `data:` URL. A host whose CSP allows fonts only from its own origin
 * (`default-src 'self'`, as GSSK Studio's does) then blocks it. The embed
 * build moves each inlined font back out into a file beside the stylesheet
 * (vite.embed.config.ts, ADR 0032).
 */

export interface FontFile {
  fileName: string;
  bytes: Uint8Array;
}

const DATA_FONT =
  /url\(\s*(["']?)data:font\/([a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)\1\s*\)/g;

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * The stylesheet with each `url(data:font/…)` replaced by a file name, and
 * the files. `name` picks a file's name from its bytes and extension.
 */
export function extractDataFonts(
  css: string,
  name: (bytes: Uint8Array, ext: string) => string
): { css: string; files: FontFile[] } {
  const files: FontFile[] = [];
  const byData = new Map<string, string>();
  const out = css.replace(
    DATA_FONT,
    (_m, _q: string, ext: string, b64: string) => {
      let fileName = byData.get(b64);
      if (!fileName) {
        const bytes = fromBase64(b64);
        fileName = name(bytes, ext);
        byData.set(b64, fileName);
        files.push({ fileName, bytes });
      }
      return `url("${fileName}")`;
    }
  );
  return { css: out, files };
}
