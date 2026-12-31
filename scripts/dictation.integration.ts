// The speech engine and model that go on the site, hearing a recording:
//   npm run test:dictation   (DICTATION_DIR, default .dictation, is where
//   scripts/get-dictation.ts put them)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SAMPLE_RATE, SpeechEngine } from '../src/dictation/engine.ts';
import { savedModel } from '../src/dictation/model.ts';
import { heard } from '../src/dictation/transcript.ts';

const dir = process.env.DICTATION_DIR || '.dictation';
// 16-bit mono at 16 kHz, after a 44-byte header (fixtures/dictation/README.md).
const wav = fs.readFileSync(
  path.join(import.meta.dirname, '../fixtures/dictation/ask-not.wav')
);
const samples = new Int16Array(
  wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length)
);

for (const relaxed of [false, true])
  test(`${relaxed ? 'the relaxed SIMD' : 'the plain'} engine writes down what is said`, async () => {
    const files = await savedModel({
      relaxed,
      store: {
        get: async (name) =>
          new Uint8Array(fs.readFileSync(path.join(dir, name))),
        put: async () => {},
      },
      fetch: () => assert.fail('Nothing is fetched.'),
    });
    assert.ok(files, `the files in ${dir} are whole`);
    const engine = await SpeechEngine.load(files);
    engine.start(['Kennedy', 'evapotranspiration']);
    let text = '';
    let partials = 0;
    const take = (events: Parameters<typeof heard>[0]) => {
      const h = heard(events);
      text += ` ${h.text}`;
      if (h.partial) partials++;
    };
    const PIECE = SAMPLE_RATE / 10;
    for (let at = 0; at < samples.length; at += PIECE)
      take(
        engine.push(
          Float32Array.from(samples.slice(at, at + PIECE), (s) => s / 32768)
        )
      );
    take(engine.finish());
    assert.match(
      text.toLowerCase().replace(/[^a-z]+/g, ' '),
      /what your country can do for you/
    );
    assert.ok(partials > 0, 'words show before they are final');
    assert.deepEqual(engine.finish(), []);
  });
