import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { svgInfo } from './svg.ts';

const NS = 'xmlns="http://www.w3.org/2000/svg"';

describe('svgInfo', () => {
  test('width and height in px are 96 to the inch', () => {
    assert.deepEqual(svgInfo(`<svg ${NS} width="640" height="320px"/>`), {
      type: 'svg',
      widthBp: 480,
      heightBp: 240,
    });
  });

  test('absolute units', () => {
    const w = (v: string) =>
      svgInfo(`<svg ${NS} width="${v}" height="72pt"/>`)?.widthBp;
    assert.equal(w('2in'), 144);
    assert.equal(w('10pt'), 10);
    assert.equal(w('2pc'), 24);
    assert.equal(w('2.54cm'), 72);
    assert.equal(w('25.4mm'), 72);
    assert.equal(w('101.6q'), 72);
  });

  test('without a size, the viewBox gives it; with one side, its shape does', () => {
    assert.deepEqual(svgInfo(`<svg viewBox="0 0 400,200" ${NS}></svg>`), {
      type: 'svg',
      widthBp: 300,
      heightBp: 150,
    });
    assert.deepEqual(
      svgInfo(`<svg ${NS} width="100%" height="96" viewBox="0 0 2 1"/>`),
      { type: 'svg', widthBp: 144, heightBp: 72 }
    );
    assert.deepEqual(svgInfo(`<svg ${NS} width="96" viewBox='0 0 2 1'/>`), {
      type: 'svg',
      widthBp: 72,
      heightBp: 36,
    });
  });

  test('no usable size: an SVG of unknown size', () => {
    for (const attrs of [
      '',
      'width="2em" height="1em"',
      'width="0" height="0"',
      'viewBox="0 0 0 5"',
      'viewBox="0 0 x"',
      'width="96" height="50%"',
    ])
      assert.deepEqual(svgInfo(`<svg ${NS} ${attrs}/>`), { type: 'svg' });
  });

  test('a declaration, doctype, comments and a byte-order mark come first', () => {
    const text = `\uFEFF<?xml version="1.0"?>\n<!-- <svg width="1"> -->\n<!DOCTYPE svg PUBLIC "a" "b">\n<svg ${NS}\n  width='96' height='96'>`;
    assert.equal(svgInfo(text)?.widthBp, 72);
  });

  test('stroke-width is not a width, and a > in a value does not end the tag', () => {
    assert.deepEqual(
      svgInfo(
        `<svg stroke-width="9" aria-label="a > b" ${NS} width="96" height="96"/>`
      ),
      { type: 'svg', widthBp: 72, heightBp: 72 }
    );
  });

  test('anything a browser would not draw as an SVG image is refused', () => {
    assert.equal(svgInfo('<svg width="1" height="1"/>'), null); // no namespace
    assert.equal(svgInfo('<html><svg/></html>'), null);
    assert.equal(svgInfo('<svgfoo/>'), null);
    assert.equal(svgInfo('nope'), null);
    assert.equal(svgInfo(''), null);
  });
});
