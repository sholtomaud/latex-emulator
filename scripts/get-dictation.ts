// The speech model for dictation (ADR 0085), from a fixed commit of
// TinyASR, each file checked against its hash.
//   node scripts/get-dictation.ts <out dir>
// deploy.yml puts it on the site; `npm run dictation` gives it to the dev
// server. Files that are there already are kept.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE_API, INDEX } from '../src/dictation/model.ts';
import type { ModelFile, ModelIndex } from '../src/dictation/model.ts';

// To update: change the commit and every size and hash, check that
// tinyasr_version is still ENGINE_API, and run `npm run test:dictation`.
const COMMIT = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84';
const FROM = `https://raw.githubusercontent.com/sholtomaud/tinyasr/${COMMIT}/`;

// The model's and the detector's names don't end in .gz: a server may then
// say that they are compressed, and the browser would unpack them itself.
const FILES: (ModelFile & { from: string })[] = [
  {
    from: 'web/tinyasr.wasm',
    name: 'tinyasr.wasm',
    role: 'engine',
    bytes: 885977,
    sha256: 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7',
  },
  {
    from: 'web/tinyasr-relaxed.wasm',
    name: 'tinyasr-relaxed.wasm',
    role: 'engine-relaxed',
    bytes: 881201,
    sha256: '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d',
  },
  {
    from: 'models/silero_vad.onnx.gz',
    name: 'pauses.bin',
    role: 'pauses',
    bytes: 1936861,
    sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
  },
  {
    from: 'models/en-ru-uk.tzf.gz',
    name: 'english.bin',
    role: 'model',
    bytes: 33400935,
    sha256: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
  },
];
const LICENSE = {
  from: 'LICENSE',
  name: 'LICENSE.txt',
  sha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
};
const NOTICE = `Speech recognition: TinyASR, https://github.com/sholtomaud/tinyasr
(from https://github.com/dkaraush/tinyasr), commit ${COMMIT}.
The engine (tinyasr*.wasm) and the model (english.bin) are under the Apache
License 2.0, in LICENSE.txt. The files are unchanged; some are renamed.

The model was trained primarily on YODAS v3 (ESPnet, CC BY 3.0),
https://huggingface.co/datasets/espnet/yodas3.

Pauses are found with Silero VAD (pauses.bin),
https://github.com/snakers4/silero-vad, under the MIT License:

MIT License

Copyright (c) 2020-present Silero Team

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/get-dictation.ts <out dir>');
fs.mkdirSync(out, { recursive: true });

const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');

async function fetched(from: string): Promise<Uint8Array> {
  for (let attempt = 1; ; attempt++)
    try {
      const r = await fetch(FROM + from);
      if (!r.ok) throw new Error(`${FROM}${from}: HTTP ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    } catch (e) {
      if (attempt === 4) throw e;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
}

for (const { from, name, sha256 } of [...FILES, LICENSE]) {
  const file = path.join(out, name);
  if (fs.existsSync(file) && hash(fs.readFileSync(file)) === sha256) continue;
  const bytes = await fetched(from);
  if (hash(bytes) !== sha256)
    throw new Error(`${from} isn’t the file this app was tested with.`);
  fs.writeFileSync(file, bytes);
}
fs.writeFileSync(path.join(out, 'NOTICE.txt'), NOTICE);
const index: ModelIndex = {
  api: ENGINE_API,
  files: FILES.map(({ name, role, bytes, sha256 }) => ({
    name,
    role,
    bytes,
    sha256,
  })),
};
fs.writeFileSync(path.join(out, INDEX), `${JSON.stringify(index, null, 2)}\n`);
console.log(`The speech model is in ${out}`);
