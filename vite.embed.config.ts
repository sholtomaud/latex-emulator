import { resolve } from 'node:path';
import { defineConfig } from 'vite';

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
  build: {
    outDir: 'dist-embed',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    // Monaco's CSS loads with Monaco, when the editor first opens.
    cssCodeSplit: true,
    lib: {
      entry: resolve(import.meta.dirname, 'src/embed/index.ts'),
      formats: ['es'],
      fileName: 'latex-emulator',
    },
  },
  worker: { format: 'es' },
});
