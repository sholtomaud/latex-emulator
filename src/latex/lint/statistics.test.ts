import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { chiSquaredP, fP, tP, zP } from './statistics.ts';

/** Critical values from standard statistical tables. */
describe('p-values', () => {
  const near = (actual: number, expected: number, tolerance = 5e-5) =>
    assert.ok(Math.abs(actual - expected) < tolerance, `${actual}`);

  test('two-tailed t and z', () => {
    near(tP(2.228, 10), 0.05);
    near(tP(12.706, 1), 0.05);
    near(tP(2.763, 28), 0.01);
    near(tP(0, 5), 1);
    near(zP(1.959964), 0.05);
    near(zP(-2.575829), 0.01);
  });

  test('upper-tail F and chi-squared', () => {
    near(fP(4.965, 1, 10), 0.05);
    near(fP(3.4928, 2, 20), 0.05);
    near(fP(0, 2, 20), 1);
    near(chiSquaredP(3.8415, 1), 0.05);
    near(chiSquaredP(18.307, 10), 0.05);
    near(chiSquaredP(2, 10), 0.99634);
    near(chiSquaredP(0, 3), 1);
  });
});
