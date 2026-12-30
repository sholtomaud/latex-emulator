/** The packs of the extensions that ship (ADR 0069), as the app has them. */
import fs from 'node:fs';
import { readManifest } from '../extensions/manifest.ts';
import { packsFrom } from '../submission/packs/index.ts';

const packs = fs
  .globSync('extensions/*/manifest.json')
  .flatMap(
    (path) => readManifest(JSON.parse(fs.readFileSync(path, 'utf8'))).packs
  );
packsFrom(() => packs);
