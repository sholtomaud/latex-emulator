import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { extractDataFonts } from './src/embed/data-fonts.ts';

/** Library mode inlines a stylesheet's fonts; put them back in files (data-fonts.ts). */
function fontFiles(): Plugin {
  return {
    name: 'latex-emulator:font-files',
    generateBundle(_options, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.css'))
          continue;
        const source =
          typeof asset.source === 'string'
            ? asset.source
            : new TextDecoder().decode(asset.source);
        const { css, files } = extractDataFonts(
          source,
          (bytes, ext) =>
            `font-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.${ext}`
        );
        asset.source = css;
        for (const f of files)
          this.emitFile({
            type: 'asset',
            fileName: f.fileName,
            source: f.bytes,
          });
      }
    },
  };
}

/** The public interface as the build's type declarations (src/embed/api.ts). */
function declarations(): Plugin {
  return {
    name: 'latex-emulator:declarations',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'latex-emulator.d.ts',
        source: readFileSync(
          resolve(import.meta.dirname, 'src/embed/api.ts'),
          'utf8'
        ),
      });
      this.emitFile({
        type: 'asset',
        fileName: 'latex-emulator-client.d.ts',
        source:
          "export { connectFrame } from './latex-emulator.js';\nexport type * from './latex-emulator.js';\n",
      });
    },
  };
}

/**
 * The embeddable components as one ES module and its chunks
 * (`npm run build:embed` → dist-embed/, ADR 0032), for hosts such as
 * GSSK Studio, which vendor a build pinned by commit and SHA-256. Every
 * worker, font and dictionary is emitted beside it and resolved against
 * import.meta.url, so it runs from whatever path the host serves it at.
 */
export default defineConfig({
  base: './',
  // The app's icons, manifest and service worker are not the host's.
  publicDir: false,
  plugins: [fontFiles(), declarations()],
  build: {
    outDir: 'dist-embed',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    // Monaco's CSS loads with Monaco, when the editor first opens.
    cssCodeSplit: true,
    lib: {
      entry: {
        'latex-emulator': resolve(import.meta.dirname, 'src/embed/index.ts'),
        // What a host page needs to drive one in an iframe (ADR 0056).
        'latex-emulator-client': resolve(
          import.meta.dirname,
          'src/embed/client.ts'
        ),
      },
      formats: ['es'],
    },
  },
  worker: { format: 'es' },
});
