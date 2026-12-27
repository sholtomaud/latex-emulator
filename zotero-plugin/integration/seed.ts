/**
 * What the real-Zotero test needs in the library but can't add over
 * Zotero's own HTTP server: a PDF attachment with a highlight. A second,
 * test-only plugin adds an endpoint for it; it is never shipped.
 */
import { zip } from '../../src/util/zip.ts';

export const SEED_PATH = '/latex-emulator-test/attach';
export const SEED_ID = 'latex-emulator-test@sholtomaud.github.io';

const BOOTSTRAP = `
async function attach({ parent, path, highlight }) {
  const library = Zotero.Libraries.userLibraryID;
  const item = await Zotero.Items.getByLibraryAndKeyAsync(library, parent);
  const file = await Zotero.Attachments.importFromFile({
    file: path,
    parentItemID: item.id,
    contentType: 'application/pdf',
  });
  await Zotero.Annotations.saveFromJSON(file, {
    key: Zotero.DataObjectUtilities.generateKey(),
    type: 'highlight',
    color: '#ffd400',
    sortIndex: '00001|000000|00072',
    position: { pageIndex: 1, rects: [[72, 700, 300, 712]] },
    tags: [{ name: 'definition' }],
    ...highlight,
  });
  return file.key;
}

async function startup() {
  await Zotero.initializationPromise;
  function Endpoint() {}
  Endpoint.prototype = {
    supportedMethods: ['POST'],
    supportedDataTypes: ['application/json'],
    async init({ data }) {
      try {
        return [200, 'text/plain', await attach(data)];
      } catch (e) {
        return [500, 'text/plain', String(e) + '\\n' + e.stack];
      }
    },
  };
  Zotero.Server.Endpoints['${SEED_PATH}'] = Endpoint;
}
function shutdown() {
  delete Zotero.Server.Endpoints['${SEED_PATH}'];
}
function install() {}
function uninstall() {}
`;

const bytes = (s: string) => new TextEncoder().encode(s);

export const seedXpi = (zotero: { min: string; max: string }) =>
  zip([
    {
      path: 'manifest.json',
      bytes: bytes(
        JSON.stringify({
          manifest_version: 2,
          name: 'LaTeX Emulator test data',
          version: '1.0',
          applications: {
            zotero: {
              id: SEED_ID,
              update_url: 'https://example.org/none.json',
              strict_min_version: zotero.min,
              strict_max_version: zotero.max,
            },
          },
        })
      ),
    },
    { path: 'bootstrap.js', bytes: bytes(BOOTSTRAP) },
  ]);

/** A PDF with one line of plain ASCII text on each page. */
export function pdf(pages: string[]): string {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  pages.forEach((line, i) => {
    const stream = `BT /F1 12 Tf 72 700 Td (${line}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
    );
  });
  let out = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) out += `${String(at).padStart(10, '0')} 00000 n \n`;
  return `${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}
