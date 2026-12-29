import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES } from './templates.ts';
import { renderDocument } from '../render/render-document.ts';
import { parse } from '../latex/parser/parser.ts';
import { findPack } from '../submission/packs/index.ts';
import '../test-support/shipped-packs.ts';
import { checkPack } from '../submission/check-pack.ts';

describe('the templates', () => {
  test('each parses cleanly and has a pack that exists', () => {
    assert.strictEqual(
      new Set(TEMPLATES.map((t) => t.id)).size,
      TEMPLATES.length
    );
    for (const t of TEMPLATES) {
      assert.deepStrictEqual(parse(t.source).diagnostics, [], t.id);
      // LaTeX takes a [ after \\ for a length.
      assert.doesNotMatch(t.source, /\\\\\s*\[/, t.id);
      // Nor does \\item, whose [ starts a label.
      assert.doesNotMatch(t.source, /\\item\s*\[/, t.id);
      if (t.group === 'Grants' || t.group === 'Tenders')
        assert.deepStrictEqual(renderDocument(t.source).diagnostics, [], t.id);
      if (t.pack) assert.ok(findPack(t.pack), t.id);
    }
  });
  test('a template meets its own venue’s rules, before any writing', () => {
    for (const t of TEMPLATES) {
      if (!t.pack) continue;
      const errors = checkPack(findPack(t.pack)!, {
        name: t.name,
        source: t.source,
        bibFiles: {},
        images: [],
        bstStyles: {},
      }).filter((f) => f.severity === 'error');
      assert.deepStrictEqual(
        errors.map((f) => f.message),
        [],
        t.id
      );
    }
  });
});
