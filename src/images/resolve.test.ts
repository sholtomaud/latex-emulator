import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveGraphic,
  resolvePreviewGraphic,
  GRAPHICS_EXTENSIONS,
} from './resolve.ts';

describe('resolveGraphic (graphicx + pdftex.def)', () => {
  const names = [
    'plot.png',
    'plot.pdf',
    'figs/map.jpg',
    'photo.JPG',
    'a.b.png',
  ];

  test('an explicit extension must match exactly', () => {
    assert.equal(resolveGraphic('plot.png', names), 'plot.png');
    assert.equal(resolveGraphic('photo.JPG', names), 'photo.JPG');
    assert.equal(resolveGraphic('photo.jpg', names), null);
    assert.equal(resolveGraphic('a.b.png', names), 'a.b.png');
  });

  test('no extension: \\DeclareGraphicsExtensions order (.pdf before .png)', () => {
    assert.equal(resolveGraphic('plot', names), 'plot.pdf');
    assert.equal(resolveGraphic('photo', names), 'photo.JPG');
    assert.equal(resolveGraphic('a.b', names), 'a.b.png');
    assert.equal(resolveGraphic('nothing', names), null);
    assert.deepEqual(GRAPHICS_EXTENSIONS.slice(0, 5), [
      '.pdf',
      '.png',
      '.jpg',
      '.mps',
      '.jpeg',
    ]);
  });

  test('the document folder first, then each \\graphicspath directory', () => {
    assert.equal(resolveGraphic('figs/map', names), 'figs/map.jpg');
    assert.equal(
      resolveGraphic('map', names, ['other/', 'figs/']),
      'figs/map.jpg'
    );
    assert.equal(resolveGraphic('./plot.png', names), 'plot.png');
    // A directory without its trailing slash still works.
    assert.equal(resolveGraphic('map', names, ['figs']), 'figs/map.jpg');
  });
});

describe('resolvePreviewGraphic: an SVG stands in for what pdflatex reads', () => {
  const at = (arg: string, names: string[], path?: string[]) =>
    resolvePreviewGraphic(arg, names, path);

  test('a name pdflatex finds is used as it is', () => {
    assert.deepEqual(at('a', ['a.png', 'a.svg']), { name: 'a.png' });
  });

  test('a PDF is drawn from the SVG beside it', () => {
    assert.deepEqual(at('f/a', ['f/a.pdf', 'f/a.svg']), {
      name: 'f/a.pdf',
      drawn: 'f/a.svg',
    });
    assert.deepEqual(at('a.pdf', ['a.pdf']), { name: 'a.pdf' });
  });

  test('an SVG alone answers its name, or the PNG a project gets for it', () => {
    assert.deepEqual(at('./a', ['a.svg']), { name: 'a.svg' });
    assert.deepEqual(at('a.png', ['a.svg']), { name: 'a.svg' });
    assert.deepEqual(at('a', ['figs/a.svg'], ['figs']), {
      name: 'figs/a.svg',
    });
    assert.equal(at('a.pdf', ['a.svg']), null);
    assert.equal(at('b', ['a.svg']), null);
  });

  test('naming the .svg itself is found, but pdflatex can’t read it', () => {
    assert.deepEqual(at('a.svg', ['a.svg']), {
      name: 'a.svg',
      unreadable: true,
    });
  });
});
