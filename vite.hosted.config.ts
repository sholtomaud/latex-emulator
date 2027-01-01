import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** The page says what it is, so that opened by itself it still stores nothing. */
function hostedPage(): Plugin {
  return {
    name: 'latex-emulator:hosted-page',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html
          .replace('<html ', '<html data-hosted="hosted" ')
          // The host is what gets installed, with its own icon.
          .replace(/^.*<link rel="(icon|manifest|apple-touch-icon)".*\n/gm, ''),
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'latex-emulator-client.d.ts',
        source: readFileSync(
          resolve(import.meta.dirname, 'src/embed/api.ts'),
          'utf8'
        ),
      });
    },
  };
}

/**
 * The whole app for another app to show in an iframe (`npm run build:hosted`
 * → dist-hosted/, ADR 0101), and the client that app drives it with. It runs
 * from whatever path the host serves it at. No service worker: the host
 * decides what is kept for offline use.
 */
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [hostedPage()],
  build: {
    outDir: 'dist-hosted',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rolldownOptions: {
      preserveEntrySignatures: 'exports-only',
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        'latex-emulator-client': resolve(
          import.meta.dirname,
          'src/embed/client.ts'
        ),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'latex-emulator-client'
            ? '[name].js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
  worker: { format: 'es' },
});
