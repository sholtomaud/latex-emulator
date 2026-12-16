import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  importReport,
  projectRoots,
  readProjectZip,
  unsupportedFeatures,
} from './project-import.ts';
import type { ZipFile } from '../util/zip.ts';

const text = (s: string) => new TextEncoder().encode(s);
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44,
  0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0,
]);
const zipOf = (files: Record<string, string | Uint8Array>): ZipFile[] =>
  Object.entries(files).map(([path, v]) => ({
    path,
    bytes: typeof v === 'string' ? text(v) : v,
  }));

const MAIN = String.raw`\documentclass{article}
\begin{document}
\input{sections/intro}
\includegraphics{figures/plot}
\bibliography{refs}
\end{document}
`;

describe('projectRoots', () => {
  test('files at the top: one project, named after the archive', () => {
    assert.deepEqual(projectRoots(['main.tex', 'figs/a.png'], 'My Paper.zip'), [
      { root: '', name: 'My Paper' },
    ]);
  });

  test('one folder at the top (Overleaf, Prism’s project export)', () => {
    assert.deepEqual(
      projectRoots(['paper/main.tex', 'paper/x/y.tex'], 'paper.zip'),
      [{ root: 'paper/', name: 'paper' }]
    );
  });

  test('a folder per project (Prism’s export of all projects)', () => {
    assert.deepEqual(
      projectRoots(
        [
          'export/Thesis/main.tex',
          'export/Thesis/ch1.tex',
          'export/Grant/proposal.tex',
          'export/conversations/1.json',
          'export/export-errors.json',
        ],
        'prism.zip'
      ),
      [
        { root: 'export/Grant/', name: 'Grant' },
        { root: 'export/Thesis/', name: 'Thesis' },
      ]
    );
  });

  test('macOS and Prism extras are not projects', () => {
    assert.deepEqual(
      projectRoots(
        ['__MACOSX/paper/._main.tex', 'paper/main.tex', 'paper/.DS_Store'],
        'paper.zip'
      ),
      [{ root: 'paper/', name: 'paper' }]
    );
  });

  test('nothing with a .tex file: no projects', () => {
    assert.deepEqual(projectRoots(['notes/a.md'], 'notes.zip'), []);
  });
});

describe('readProjectZip', () => {
  test('a project: inputs inlined, images and .bib files found', async () => {
    const r = await readProjectZip(
      zipOf({
        'paper/main.tex': MAIN,
        'paper/sections/intro.tex': 'Hello \\cite{k}.\n',
        'paper/figures/plot.png': PNG,
        'paper/figures/unused.png': PNG,
        'paper/refs.bib': '@misc{k, title={T}}',
        'paper/main.pdf': '%PDF',
      }),
      'paper.zip'
    );
    assert.ok(r.ok);
    assert.equal(r.projects.length, 1);
    const p = r.projects[0];
    assert.equal(p.name, 'paper');
    assert.equal(p.texPath, 'main.tex');
    assert.match(
      p.source,
      /\\begin\{document\}\nHello \\cite\{k\}\.\n\\includegraphics/
    );
    assert.deepEqual(p.inlined, ['sections/intro.tex']);
    assert.deepEqual(
      p.images.map((i) => i.name),
      ['figures/plot.png']
    );
    assert.deepEqual(p.bibFiles, [
      { name: 'refs', source: '@misc{k, title={T}}' },
    ]);
    assert.deepEqual(p.missing, []);
  });

  test('a main file not named after the folder: main.tex wins over a standalone part', async () => {
    const r = await readProjectZip(
      zipOf({
        'fig.tex':
          '\\documentclass{standalone}\\begin{document}x\\end{document}',
        'main.tex': '\\documentclass{article}\\begin{document}y\\end{document}',
      }),
      'p.zip'
    );
    assert.ok(r.ok);
    assert.equal(r.projects[0].texPath, 'main.tex');
  });

  test('reports a missing input and the unsupported commands', async () => {
    const r = await readProjectZip(
      zipOf({
        'main.tex':
          '\\documentclass{article}\\begin{document}\\input{gone}\\foo{x}\\end{document}',
      }),
      'p.zip'
    );
    assert.ok(r.ok);
    assert.deepEqual(r.projects[0].missing, ['gone.tex']);
    assert.deepEqual(r.projects[0].unsupported, ['\\foo']);
  });

  test('every project of an all-projects export', async () => {
    const r = await readProjectZip(
      zipOf({
        'A/main.tex':
          '\\documentclass{article}\\begin{document}a\\end{document}',
        'B/main.tex':
          '\\documentclass{article}\\begin{document}b\\end{document}',
        'conversations/c.json': '{}',
      }),
      'all.zip'
    );
    assert.ok(r.ok);
    assert.deepEqual(
      r.projects.map((p) => p.name),
      ['A', 'B']
    );
  });

  test('no .tex file anywhere', async () => {
    const r = await readProjectZip(zipOf({ 'a.txt': 'x' }), 'a.zip');
    assert.deepEqual(r, {
      ok: false,
      message: 'a.zip has no LaTeX project in it (no .tex file).',
    });
  });
});

describe('unsupportedFeatures', () => {
  test('distinct commands, environments and the class, in order', () => {
    assert.deepEqual(
      unsupportedFeatures(
        String.raw`\documentclass{memoir}\begin{document}\foo \foo \begin{tikzpicture}\end{tikzpicture}\bar\end{document}`
      ),
      ['the memoir class', '\\foo', 'tikzpicture environment', '\\bar']
    );
  });

  test('nothing for a supported document', () => {
    assert.deepEqual(
      unsupportedFeatures(
        '\\documentclass{article}\\begin{document}\\emph{x}\\end{document}'
      ),
      []
    );
  });
});

describe('importReport', () => {
  const base = {
    name: 'paper',
    texPath: 'main.tex',
    source: '',
    bibFiles: [],
    images: [],
    missing: [],
    saved: {},
    inlined: [],
    unsupported: [],
  };

  test('a clean import', () => {
    assert.equal(importReport(base), 'Imported “paper” from main.tex.');
  });

  test('everything worth knowing, briefly', () => {
    assert.equal(
      importReport({
        ...base,
        images: [{ name: 'a.png', bytes: PNG }],
        inlined: ['a.tex', 'b.tex'],
        missing: ['gone.tex', 'fig'],
        unsupported: ['\\foo', 'tikzpicture environment'],
      }),
      'Imported “paper” from main.tex with 1 image. ' +
        'Merged a.tex, b.tex into it, since the emulator doesn’t support multi-file projects yet. ' +
        'Not in the zip: gone.tex, fig. ' +
        'Not supported yet, shown as plain text: \\foo, tikzpicture environment.'
    );
  });
});
