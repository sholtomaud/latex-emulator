import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// The app, plus a bare page that hosts the embeddable components
// (embed.html, ADR 0032) and an example host with its own figures (ADR 0033), so the e2e suite runs them outside the app.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        embed: resolve(import.meta.dirname, 'embed.html'),
        example: resolve(import.meta.dirname, 'example-host.html'),
      },
    },
  },
});
