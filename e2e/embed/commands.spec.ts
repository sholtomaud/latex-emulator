import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { LatexFrame, LatexWorkbenchElement } from '../../src/embed/api.ts';

/**
 * What a host page can do with the workbench (#77, ADR 0056), on the built
 * package: the shared commands as methods, their events, and the same from
 * another origin through an iframe.
 */
const SOURCE = `\\documentclass{article}
\\begin{document}
\\section{Method}\\label{sec:m}
We see in Section~\\ref{sec:m} that it work.
See also Section~\\ref{sec:none}.
\\bibliographystyle{plain}
\\bibliography{refs}
\\end{document}
`;
const BIBTEX =
  '@book{odum, author={Odum, Howard}, title={Environmental Accounting}, year={1996}}';

type Host = Window & {
  paper: Promise<LatexFrame>;
  heard: [string, unknown][];
};

const listen = (page: Page) =>
  page.evaluate((source) => {
    const w = window as unknown as Host;
    const paper = document.querySelector('latex-workbench')!;
    w.heard = [];
    for (const type of [
      'latex-diagnostics',
      'latex-suggestions',
      'latex-reference',
    ])
      paper.addEventListener(type, (e) =>
        w.heard.push([type, (e as CustomEvent).detail])
      );
    paper.setSource(source);
  }, SOURCE);

const onPaper = <T, A>(
  page: Page,
  fn: (paper: LatexWorkbenchElement, arg: A) => T,
  arg?: A
) =>
  page.locator('latex-workbench').evaluate(fn as never, arg) as Promise<
    Awaited<T>
  >;

const typeset = (page: Page) =>
  page.frameLocator('latex-document iframe').locator('.latex-page');

test('a host reads, checks and edits the document by its parts', async ({
  page,
}) => {
  await page.goto('/workbench');
  await listen(page);

  const outline = await onPaper(page, (paper) => paper.getOutline());
  expect(outline.nodes[0]).toMatchObject({
    id: 'label:sec:m',
    title: 'Method',
    number: '1',
  });
  // Syntax, spelling and references, whichever part found them.
  const found = await onPaper(page, (paper) => paper.getDiagnostics());
  expect(found.map((d) => d.code)).toContain('ref/undefined-reference');
  const event = await page.evaluate(
    () =>
      (window as unknown as Host).heard.findLast(
        ([type]) => type === 'latex-diagnostics'
      )?.[1]
  );
  expect(event).toEqual({ source: SOURCE, diagnostics: found });

  const applied = await onPaper(page, (paper) =>
    paper.applyEdit({
      quote: '\\ref{sec:none}',
      replacement: '\\ref{sec:m}',
      intent: 'The label is sec:m',
    })
  );
  expect(applied.status).toBe('applied');
  expect(applied.check).toMatchObject({
    complete: true,
    undefined_references: [],
    rendered: { changes: [{ after: expect.stringContaining('Section 1.') }] },
  });
  await expect(typeset(page)).toContainText('See also Section 1.');

  const failure = await onPaper(page, (paper) =>
    paper.getNode({ id: 'label:gone' }).catch((e) => [e.name, e.code])
  );
  expect(failure).toEqual(['LatexCommandError', 'not-found']);
});

test('a proposed edit is marked until the host accepts or rejects it', async ({
  page,
}) => {
  await page.goto('/workbench');
  await listen(page);
  const propose = (replacement: string) =>
    onPaper(
      page,
      (paper, text) =>
        paper.proposeEdit({
          quote: 'it work',
          replacement: text,
          intent: 'Grammar',
        }),
      replacement
    );
  const suggestions = () => onPaper(page, (paper) => paper.getSuggestions());
  const editor = page.locator('latex-source-editor');

  const { change_id } = await propose('it works');
  const [s] = await suggestions();
  expect(s).toMatchObject({
    id: change_id,
    line: 4,
    old: 'work',
    text: 'works',
    intent: 'Grammar',
  });
  await expect(editor.locator('.latex-inserted')).toHaveText('works');
  await expect(editor.locator('.latex-deleted')).toHaveText('work');
  await expect(typeset(page)).toContainText('that it works.');

  expect(
    await onPaper(page, (paper, id) => paper.rejectSuggestion(id), s.id)
  ).toBe(true);
  expect(await onPaper(page, (paper) => paper.getSource())).toBe(SOURCE);
  await expect(editor.locator('.latex-inserted')).toHaveCount(0);

  await propose('it works');
  const [again] = await suggestions();
  await onPaper(page, (paper, id) => paper.acceptSuggestion(id), again.id);
  expect(await suggestions()).toEqual([]);
  expect(await onPaper(page, (paper) => paper.value)).toContain('it works.');
  await expect(editor.locator('.latex-inserted')).toHaveCount(0);

  const counts = await page.evaluate(() =>
    (window as unknown as Host).heard
      .filter(([type]) => type === 'latex-suggestions')
      .map(([, d]) => (d as { suggestions: unknown[] }).suggestions.length)
  );
  expect(counts).toEqual([1, 0, 1, 0]);

  // Read-only: nobody edits it, the host's commands included.
  const refused = await onPaper(page, (paper) => {
    paper.readOnly = true;
    return paper
      .applyEdit({ quote: 'We', replacement: 'I', intent: 'x' })
      .catch((e) => e.code);
  });
  expect(refused).toBe('unavailable');
});

test('a reference is added to the host’s bibliography, and can be cited', async ({
  page,
}) => {
  await page.goto('/workbench');
  await listen(page);
  const cite = () =>
    onPaper(page, (paper) =>
      paper
        .applyEdit({
          quote: 'See also',
          replacement: 'See~\\cite{odum} and',
          intent: 'Source',
        })
        .then(
          (r) => r.status,
          (e) => e.code
        )
    );
  expect(await cite()).toBe('refused');
  expect(
    await onPaper(
      page,
      (paper, bibtex) => paper.addReference({ bibtex }),
      BIBTEX
    )
  ).toEqual({ key: 'odum', file: 'refs.bib' });
  expect(
    await page.evaluate(() =>
      (window as unknown as Host).heard.find(([t]) => t === 'latex-reference')
    )
  ).toEqual([
    'latex-reference',
    { key: 'odum', file: 'refs', bibFiles: { refs: `${BIBTEX}\n` } },
  ]);
  expect(await cite()).toBe('applied');
  await expect(typeset(page)).toContainText('Environmental Accounting');
});

test('a host on another origin drives it in an iframe', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) problems.push(m.text());
  });
  const loaded: string[] = [];
  page.on('request', (r) => {
    if (r.frame() === page.mainFrame()) loaded.push(new URL(r.url()).pathname);
  });
  await page.goto('/framed');
  const answers = await page.evaluate(
    async ([source, bibtex]) => {
      const w = window as unknown as Host;
      const paper = await w.paper;
      const rendered = new Promise<string>((resolve) =>
        paper.addEventListener('latex-rendered', (e) => {
          const { source: s, figures } = (e as CustomEvent).detail;
          if (s === source && figures.length) resolve(figures[0]);
        })
      );
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>';
      await paper.set({
        value: source,
        images: { 'levels.svg': new Blob([svg], { type: 'image/svg+xml' }) },
      });
      const { nodes } = await paper.getOutline();
      const files = await paper.projectFiles();
      const { key } = await paper.addReference({ bibtex });
      return {
        figure: await rendered,
        first: nodes[0].id,
        files: Object.keys(files).sort(),
        png: files['levels.png']?.size > 0,
        key,
        code: await paper.getNode({ id: 'x' }).catch((e) => e.code),
        source: await paper.getSource(),
      };
    },
    [
      SOURCE.replace(
        'See also',
        '\\includegraphics{levels}\n\nSee also'
      ).replace('\\begin{document}', '\\usepackage{graphicx}\n$&'),
      BIBTEX,
    ] as const
  );
  expect(answers).toMatchObject({
    figure: 'levels.svg',
    first: 'label:sec:m',
    png: true,
    key: 'odum',
    code: 'not-found',
  });
  expect(answers.files).toEqual(
    expect.arrayContaining(['levels.png', 'levels.svg', 'main.tex'])
  );
  // The host page loaded the client, not the editor.
  expect(loaded.filter((p) => /monaco|latex-emulator\.js/.test(p))).toEqual([]);
  expect(problems).toEqual([]);
});
