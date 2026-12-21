import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { validate } from './json-schema.ts';

describe('the test JSON Schema checker', () => {
  test('checks types, including integer as a number', () => {
    assert.deepEqual(validate({ type: 'number' }, 3), []);
    assert.deepEqual(validate({ type: 'integer' }, 2.5), [
      ': expected integer, got number',
    ]);
    assert.deepEqual(validate({ type: ['string', 'null'] }, null), []);
    assert.deepEqual(validate({ type: 'array' }, {}), [
      ': expected array, got object',
    ]);
    assert.deepEqual(validate({ type: 'object' }, []), [
      ': expected object, got array',
    ]);
    assert.deepEqual(validate({ type: 'boolean' }, 'x'), [
      ': expected boolean, got string',
    ]);
  });

  test('checks const and enum', () => {
    assert.deepEqual(validate({ const: 1 }, 1), []);
    assert.deepEqual(validate({ const: 1 }, 2), [': must be 1']);
    assert.deepEqual(validate({ enum: ['a', 'b'] }, 'c'), [
      ': must be one of ["a","b"]',
    ]);
  });

  test('checks strings', () => {
    assert.deepEqual(validate({ pattern: '^a' }, 'ab'), []);
    assert.deepEqual(validate({ pattern: '^a' }, 'ba'), [
      ': does not match ^a',
    ]);
    assert.deepEqual(validate({ minLength: 2 }, 'a'), [': shorter than 2']);
    assert.deepEqual(
      validate({ format: 'date-time' }, '2026-12-21T00:00:00Z'),
      []
    );
    assert.deepEqual(validate({ format: 'date-time' }, 'soon'), [
      ': not a date-time',
    ]);
  });

  test('checks numbers', () => {
    assert.deepEqual(validate({ minimum: 0 }, -1), [': below 0']);
    assert.deepEqual(validate({ exclusiveMinimum: 0 }, 0), [': not above 0']);
    assert.deepEqual(validate({ minimum: 0, exclusiveMinimum: -1 }, 1), []);
  });

  test('checks arrays and their items', () => {
    const s = {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: { type: 'string' },
    };
    assert.deepEqual(validate(s, ['a']), []);
    assert.deepEqual(validate(s, []), [': fewer than 1 items']);
    assert.deepEqual(validate(s, ['a', 'a']), [': items are not unique']);
    assert.deepEqual(validate(s, [1]), ['/0: expected string, got integer']);
  });

  test('checks objects: required, properties and additional properties', () => {
    const s = {
      type: 'object',
      required: ['a'],
      properties: { a: { type: 'string' } },
      additionalProperties: false,
    };
    assert.deepEqual(validate(s, { a: 'x' }), []);
    assert.deepEqual(validate(s, {}), [': missing required a']);
    assert.deepEqual(validate(s, { a: 'x', b: 1 }), [': unexpected b']);
    assert.deepEqual(
      validate({ additionalProperties: { type: 'number' } }, { b: 'x' }),
      ['/b: expected number, got string']
    );
    assert.deepEqual(validate({ required: ['a'] }, { a: 1, b: 2 }), []);
  });

  test('follows $ref into $defs, and refuses what it cannot check', () => {
    const s = {
      $defs: { n: { type: 'number' } },
      items: { $ref: '#/$defs/n' },
    };
    assert.deepEqual(validate(s, [1, 'x']), [
      '/1: expected number, got string',
    ]);
    assert.throws(() => validate({ $ref: '#/$defs/missing' }, 1), /Unresolved/);
    assert.throws(() => validate({ $ref: 'other.json' }, 1), /Unresolved/);
    assert.throws(
      () => validate({ oneOf: [] }, 1),
      /Unsupported keyword oneOf/
    );
  });
});
