import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { diagnosticsFor, movedTo } from './diagnostics-merge.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';

const d = (code: string, start: number): Diagnostic => ({
  range: { start, end: start + 1 },
  severity: 'warning',
  code,
  message: code,
  source: 'syntax',
});

describe('diagnosticsFor', () => {
  test('the preview’s and the worker’s findings for this exact text, in source order', () => {
    const state = {
      source: 'abc',
      diagnostics: [d('syntax/x', 2)],
      language: { source: 'abc', diagnostics: [d('lint/y', 0)] },
    };
    assert.deepEqual(
      diagnosticsFor(state, 'abc')!.map((x) => x.code),
      ['lint/y', 'syntax/x']
    );
  });

  test('until both have caught up with the text, nothing changes (null)', () => {
    const state = {
      source: 'old',
      diagnostics: [d('syntax/x', 0)],
      language: { source: 'new', diagnostics: [d('lint/y', 0)] },
    };
    assert.equal(diagnosticsFor(state, 'new'), null);
    assert.equal(diagnosticsFor(state, 'old'), null);
  });

  test('without a language worker, the preview’s findings alone', () => {
    const state = {
      source: 'a',
      diagnostics: [d('syntax/x', 0)],
      language: null,
    };
    assert.deepEqual(
      diagnosticsFor(state, 'a')!.map((x) => x.code),
      ['syntax/x']
    );
    assert.equal(diagnosticsFor(state, 'b'), null);
  });

  test('a finding both report (the preview before the worker first answered) shows once', () => {
    const both = d('syntax/x', 0);
    const state = {
      source: 'a',
      diagnostics: [both, d('ref/z', 0)],
      language: { source: 'a', diagnostics: [{ ...both }] },
    };
    assert.deepEqual(
      diagnosticsFor(state, 'a')!.map((x) => x.code),
      ['ref/z', 'syntax/x']
    );
  });
});

describe('extensions’ findings (ADR 0069)', () => {
  const fix = { title: 'Fix', edits: [] };
  const found = {
    source: 'one two three',
    diagnostics: [
      { ...d('extension/a/x', 0), fixes: [fix] },
      d('extension/a/y', 4),
      d('extension/a/z', 8),
    ],
  };

  test('are shown without waiting for them to catch up', () => {
    const state = {
      source: 'one too three',
      diagnostics: [],
      language: null,
      extensions: found,
    };
    const shown = diagnosticsFor(state, 'one too three')!;
    assert.deepEqual(
      shown.map((x) => x.code),
      ['extension/a/x', 'extension/a/y', 'extension/a/z']
    );
  });

  test('move with the text; what was edited goes, and old fixes too', () => {
    const moved = movedTo(found, 'one 2 three');
    assert.deepEqual(
      moved.map((x) => [x.code, x.range.start, x.fixes]),
      [
        ['extension/a/x', 0, undefined],
        ['extension/a/z', 6, undefined],
      ]
    );
    assert.equal(movedTo(found, found.source), found.diagnostics);
    assert.deepEqual(movedTo({ source: 'a', diagnostics: [] }, 'b'), []);
  });
});
