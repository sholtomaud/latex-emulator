// Build an organisation's own copy of the app (#68, ADR 0065): static files
// for any web server, with its policy in the page. See docs/private-build.md.
//   node scripts/build-private.ts <policy.json> <out dir>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { applyPolicy } from '../src/policy/html.ts';
import { parsePolicy, privacyStatement } from '../src/policy/policy.ts';

const [file, dir] = process.argv.slice(2);
if (!file || !dir) {
  console.error('usage: node scripts/build-private.ts <policy.json> <out dir>');
  process.exit(2);
}

let json: unknown;
try {
  json = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  console.error(`${file}: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
const read = parsePolicy(json);
if (!read.ok) {
  console.error(`${file}:\n${read.problems.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}
const { policy } = read;

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(dir);
const base = policy.site ? new URL(policy.site).pathname : './';
const run = (script: string, ...args: string[]) =>
  execFileSync(process.execPath, [path.join(root, script), ...args], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, LATEX_EMULATOR_SITE: policy.site },
  });

run(
  'node_modules/vite/bin/vite.js',
  'build',
  '--base',
  base,
  '--outDir',
  out,
  '--emptyOutDir'
);
// Hosts for the embeddable components: pages without the policy. And what
// `npm run dev` left in public/, made for another site.
for (const extra of ['embed.html', 'example-host.html', 'zotero', 'bridge'])
  fs.rmSync(path.join(out, extra), { recursive: true, force: true });
const index = path.join(out, 'index.html');
fs.writeFileSync(index, applyPolicy(fs.readFileSync(index, 'utf8'), policy));
// For servers that answer unknown addresses with it.
fs.copyFileSync(index, path.join(out, '404.html'));
if (policy.services.includes('zotero-app'))
  run('scripts/build-zotero-plugin.ts', out);
if (policy.services.includes('agents')) run('scripts/build-bridge.ts', out);
// Last: it lists every file, with its hash.
run('scripts/precache.ts', out);

const { headline } = privacyStatement(policy, policy.storage === 'memory');
console.log(`\n${policy.organisation}: ${headline}.\nBuilt in ${out}`);
