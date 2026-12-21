import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate } from './json-schema.ts';

/**
 * The GSSK Studio model capsule (gssk-studio issue #95, its ADR 0034): the
 * bundle an article's figures will be bound to. Its schema is vendored here,
 * unchanged, so this repository notices if the two drift apart.
 */
const read = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`gssk-capsule/${name}`, import.meta.url), 'utf8')
  ) as Record<string, unknown>;
const schema = read('capsule-v1.schema.json');
const example = read('example-capsule.json');

type Manifest = {
  files: { path: string; sha256: string; role: string }[];
  runs: { id: string; figures: string[] }[];
};

describe('the vendored GSSK capsule schema', () => {
  test('is the published version 1 schema', () => {
    assert.equal(
      schema.$id,
      'https://sholtomaud.github.io/gssk-studio/schemas/capsule-v1.schema.json'
    );
  });

  test('accepts a capsule.json the studio wrote', () => {
    assert.deepEqual(validate(schema, example), []);
    assert.equal(example.$schema, schema.$id);
  });

  test('every run lists its figure, so a figure can be bound to a run', () => {
    const m = example as unknown as Manifest;
    assert.ok(m.runs.length > 0);
    for (const r of m.runs) {
      assert.match(r.id, /^run-[0-9a-f]{12}$/);
      for (const f of r.figures)
        assert.ok(m.files.some((x) => x.path === f && x.role === 'figure'));
    }
  });

  test('refuses a file without a SHA-256, or a path that leaves the capsule', () => {
    const noHash = structuredClone(example) as unknown as Manifest;
    delete (noHash.files[0] as Partial<Manifest['files'][0]>).sha256;
    assert.match(
      validate(schema, noHash).join('\n'),
      /missing required sha256/
    );
    const escape = structuredClone(example) as unknown as Manifest;
    escape.files[0]!.path = '../outside.tex';
    assert.match(
      validate(schema, escape).join('\n'),
      /files\/0\/path: does not match/
    );
  });

  test('refuses another format or version', () => {
    assert.notDeepEqual(validate(schema, { ...example, format: 'zip' }), []);
    assert.notDeepEqual(
      validate(schema, { ...example, capsule_version: 2 }),
      []
    );
  });
});
