import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectFiles } from './project-files.ts';

const using = (...names: string[]) =>
  `\\documentclass{article}\\begin{document}\\cite{a}${names.map((n) => `\\includegraphics{${n}}`).join('')}\\bibliography{refs}\\end{document}`;
const blob = (s: string) => new Blob([s]);
const toPng = async (svg: Blob) => blob(`png of ${await svg.text()}`);
const texts = async (files: Record<string, Blob>) =>
  Object.fromEntries(
    await Promise.all(
      Object.entries(files).map(async ([n, b]) => [n, await b.text()] as const)
    )
  );

test('the source, the entries it cites, and the figures it uses', async () => {
  const source = using('p', 'gone');
  const files = await projectFiles(
    {
      source,
      bibFiles: { refs: '@misc{a, title={A}}\n@misc{b, title={B}}', x: '' },
      images: { 'p.png': blob('P'), 'unused.png': blob('U') },
    },
    toPng
  );
  const got = await texts(files);
  assert.deepEqual(Object.keys(got).sort(), ['main.tex', 'p.png', 'refs.bib']);
  assert.equal(got['main.tex'], source);
  assert.equal(got['p.png'], 'P');
  assert.match(got['refs.bib'], /@misc\{a/);
  assert.doesNotMatch(got['refs.bib'], /@misc\{b/);
});

test('an SVG gets a PNG of the same name, unless its PDF is there', async () => {
  const source = using('f/levels', 'd');
  const files = await projectFiles(
    {
      source,
      bibFiles: {},
      images: {
        'f/levels.svg': blob('L'),
        'd.svg': blob('D'),
        'd.pdf': blob('%PDF'),
      },
    },
    toPng
  );
  assert.deepEqual(await texts(files), {
    'main.tex': source,
    'f/levels.svg': 'L',
    'f/levels.png': 'png of L',
    'd.pdf': '%PDF',
    'd.svg': 'D',
  });
});

test('a figure that can’t be drawn is named in the error', async () => {
  await assert.rejects(
    projectFiles(
      {
        source: using('x'),
        bibFiles: {},
        images: { 'x.svg': blob('') },
      },
      () => Promise.reject(new Error('no canvas'))
    ),
    /“x\.svg” could not be drawn as a PNG: no canvas/
  );
});
