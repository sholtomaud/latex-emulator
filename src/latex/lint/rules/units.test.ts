import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFix, check, covered } from '../test-helpers.ts';
import { unitIn } from '../units.ts';
import { symbolUnit } from './symbol-unit.ts';
import { unitFont } from './unit-font.ts';
import { unitNotation } from './unit-notation.ts';
import { unitSpacing } from './unit-spacing.ts';

describe('units', () => {
  test('one unit, however it is written', () => {
    assert.equal(unitIn('m/s')?.id, unitIn('m s-1')?.id);
    assert.equal(unitIn('kg m2 s-2')?.dimension, unitIn('J')?.dimension);
    assert.equal(unitIn('kWh')?.dimension, unitIn('MJ')?.dimension);
    assert.equal(unitIn('ml')?.id, unitIn('mL')?.id);
    assert.equal(unitIn('W/m2')?.style, 'slash');
    assert.notEqual(unitIn('m')?.dimension, unitIn('s')?.dimension);
    for (const no of ['', 'cows', 'kg of', 'm in', '5 m'])
      assert.equal(unitIn(no), null, no);
  });
});

describe('lint/unit-spacing', () => {
  test('a unit right after its number, in text and math', () => {
    const src = 'It weighs 5kg, or $5\\mathrm{kg}$.';
    const ds = check(unitSpacing, src);
    assert.deepEqual(covered(src, ds), ['5kg', '5\\mathrm{kg']);
    assert.equal(applyFix(src, ds[0]), src.replace('5kg', '5\\,kg'));
    assert.equal(applyFix(src, ds[1]), src.replace('{kg}', '{\\,kg}'));
  });

  test('spaced units, other things after a number and compounds pass', () => {
    for (const src of [
      '5~kg, 5\\,kg, $5\\,\\mathrm{kg}$, 20\\%',
      'the 1990s, 3D, 5m people, 4G, 2nd, 10k',
      'a 5kg-bag',
      'model X5kg',
    ])
      assert.deepEqual(check(unitSpacing, src), [], src);
  });
});

describe('lint/unit-notation', () => {
  test('a second abbreviation, with a fix to the first', () => {
    const src = 'It took 5 ms, then 7 msec and 9 msec.';
    const ds = check(unitNotation, src);
    assert.deepEqual(covered(src, ds), ['msec']);
    assert.match(applyFix(src, ds[0]), /then 7 ms and/);
  });

  test('a slash and negative powers', () => {
    const src = 'At 3 m/s, and at 4 m\\,s$^{-1}$, and 5 kg/m$^2$.';
    const ds = check(unitNotation, src);
    assert.deepEqual(covered(src, ds), ['m\\,s$^{-1']);
    assert.equal(ds[0].fixes, undefined);
  });

  test('different units, and one way throughout, pass', () => {
    for (const src of ['5 ms, 5 s and 5 min', '3 m/s and 4 km/h', '5 L, 5 mL'])
      assert.deepEqual(check(unitNotation, src), [], src);
  });
});

describe('lint/unit-font', () => {
  test('italics where the unit is upright elsewhere', () => {
    for (const italic of ['$5 kg$', '$5kg$', '$5\\,kg$', '$x = {5~kg}$']) {
      const src = `From 3~kg to ${italic}.`;
      const ds = check(unitFont, src);
      assert.deepEqual(covered(src, ds), ['kg'], italic);
      assert.ok(
        applyFix(src, ds[0]).endsWith('\\mathrm{kg}$.') || italic.includes('{')
      );
    }
  });

  test('products, and units nowhere upright, pass', () => {
    for (const src of ['$5 kg$ and $6 kg$', '3 kg, $kg$', '3 mm, $x mm$'])
      assert.deepEqual(check(unitFont, src), [], src);
  });
});

describe('lint/symbol-unit', () => {
  test('a symbol that is a temperature, then a time', () => {
    const src = 'At $T = 300$ K it ran. With $T = 5\\,\\mathrm{s}$ it stopped.';
    const ds = check(symbolUnit, src);
    assert.deepEqual(covered(src, ds), ['5\\,\\mathrm{s']);
    assert.match(ds[0].message, /T is in K above and in s here/);
  });

  test('other scales of one quantity, means and other symbols pass', () => {
    for (const src of [
      '$m = 5$ kg and $m = 300$ g',
      '$E = 5$ kWh and $E = 3$ MJ',
      '$M = 5$ kg and $M = 3$ s',
      '$T_1 = 5$ K and $T_2 = 3$ s',
      '$\\hat{T} = 5$ K and $T = 3$ s',
    ])
      assert.deepEqual(check(symbolUnit, src), [], src);
  });
});
