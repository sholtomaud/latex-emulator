// Build the local MCP bridge (ADR 0055) into <out>/bridge/: one file with
// no dependencies, which the author runs with Node.
//   node scripts/build-bridge.ts <out dir>
import path from 'node:path';
import { build } from 'vite';

const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/build-bridge.ts <out dir>');

const root = path.resolve(import.meta.dirname, '..');
await build({
  configFile: false,
  root,
  // Or a build into public/ would copy public/ into itself.
  publicDir: false,
  logLevel: 'warn',
  define: {
    // An organisation's own copy (scripts/build-private.ts): the only site
    // its bridge answers.
    __SITE__: JSON.stringify(process.env.LATEX_EMULATOR_SITE || ''),
  },
  build: {
    outDir: path.resolve(out, 'bridge'),
    emptyOutDir: true,
    minify: false,
    target: 'node20',
    lib: {
      entry: path.join(root, 'src/bridge/cli.ts'),
      formats: ['es'],
      fileName: () => 'latex-emulator-bridge.mjs',
    },
    rollupOptions: { external: /^node:/ },
  },
});
console.log(`MCP bridge built in ${path.join(out, 'bridge')}`);
