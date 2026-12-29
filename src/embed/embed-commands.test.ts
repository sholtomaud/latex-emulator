import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../latex/analyze.ts';
import { renderDocument } from '../render/render-document.ts';
import type {
  LatexAddReferenceResult,
  LatexCheck,
  LatexEditResult,
  LatexNode,
  LatexOutline,
} from './api.ts';
import {
  EMBED_COMMANDS,
  LatexCommandFailure,
  embedHost,
  methodName,
  runEmbedCommand,
} from './embed-commands.ts';

const DOC = `\\documentclass{article}
\\begin{document}
\\section{Method}\\label{sec:m}
We see \\cite{odum} for it.
\\bibliography{refs}
\\end{document}
`;
const BIB = '@book{odum, author={Odum, H.}, title={Emergy}, year={1996}}';

function host(source = DOC, bib: Record<string, string> = { refs: BIB }) {
  const it = { source, bib, added: [] as unknown[], locked: false };
  return Object.assign(it, {
    host: embedHost({
      source: () => it.source,
      bibFiles: () => it.bib,
      addEntry(key, file, text) {
        it.added.push([key, file]);
        it.bib = { ...it.bib, [file]: text };
      },
      suggest(e) {
        it.source =
          it.source.slice(0, e.start) + e.text + it.source.slice(e.end);
        return 's1';
      },
      edit(e) {
        if (it.locked) return false;
        it.source =
          it.source.slice(0, e.start) + e.text + it.source.slice(e.end);
        return true;
      },
      findings: async (text) => ({
        diagnostics: analyze(text).diagnostics,
        complete: true,
      }),
      render: async (text) =>
        renderDocument(text, { bibFiles: it.bib, today: new Date(0) }).tree,
      layout: () => null,
    }),
  });
}
const run = <T>(h: ReturnType<typeof host>, method: string, args?: unknown) =>
  runEmbedCommand(h.host, method, args) as Promise<T>;
const refused = (p: Promise<unknown>, code: string, message: RegExp) =>
  assert.rejects(p, (e) => {
    assert.ok(e instanceof LatexCommandFailure);
    assert.equal(e.name, 'LatexCommandError');
    assert.equal(e.code, code);
    assert.match(e.message, message);
    return true;
  });

test('each command is a method named as JavaScript names them', () => {
  assert.deepEqual(
    EMBED_COMMANDS.map((c) => methodName(c.name)),
    [
      'getOutline',
      'getNode',
      'check',
      'proposeEdit',
      'applyEdit',
      'addReference',
    ]
  );
});

describe('the commands on a host’s document', () => {
  test('outline, read a part, and check', async () => {
    const h = host();
    const o = await run<LatexOutline>(h, 'getOutline');
    assert.deepEqual([o.class, o.nodes[0].id], ['article', 'label:sec:m']);
    const n = await run<LatexNode>(h, 'getNode', { id: 'label:sec:m' });
    assert.deepEqual(n.cites, [
      { key: 'odum', authors: 'Odum', year: '1996', title: 'Emergy' },
    ]);
    const c = await run<LatexCheck>(h, 'check');
    assert.deepEqual([c.complete, c.counts.error], [true, 0]);
  });

  test('propose and apply answer with a check', async () => {
    const h = host();
    const edit = { quote: 'We see', replacement: 'See', intent: 'Shorter' };
    const p = await run<LatexEditResult>(h, 'proposeEdit', edit);
    assert.deepEqual([p.status, p.change_id], ['proposed', 's1']);
    assert.ok(p.check.rendered?.changes.length);
    const a = await run<LatexEditResult>(h, 'applyEdit', {
      ...edit,
      quote: 'See ',
      replacement: 'Cf. ',
    });
    assert.equal(a.status, 'applied');
    assert.match(h.source, /Cf\. \\cite/);
  });

  test('a failure is an error with a stable code', async () => {
    const h = host();
    await refused(run(h, 'getNode', { id: 'label:x' }), 'not-found', /label:x/);
    await refused(run(h, 'getNode', {}), 'invalid-arguments', /id is required/);
    await refused(run(h, 'saveVersion'), 'unknown-command', /saveVersion/);
    h.locked = true;
    await refused(
      run(h, 'applyEdit', { quote: 'We', replacement: 'I', intent: 'x' }),
      'unavailable',
      /read-only/
    );
  });

  test('a new citation must be in the host’s bibliography', async () => {
    const h = host();
    const cite = (key: string) => ({
      quote: 'for it',
      replacement: `for it \\cite{${key}}`,
      intent: 'x',
    });
    await assert.rejects(run(h, 'applyEdit', cite('odum_1997')), (e: Error) => {
      assert.match(e.message, /odum_1997 is not in the bibliography/);
      assert.match(e.message, /addReference/);
      assert.doesNotMatch(e.message, /Zotero|search_items/);
      return true;
    });
    await run(h, 'applyEdit', cite('odum'));
  });

  test('or in the document’s own thebibliography', async () => {
    const h = host(
      `\\documentclass{article}\n\\begin{document}\nText.\n\\begin{thebibliography}{9}\n\\bibitem[Odum(1996)]{odum} Odum.\n\\end{thebibliography}\n\\end{document}\n`,
      {}
    );
    await run(h, 'applyEdit', {
      quote: 'Text',
      replacement: 'Text \\cite{odum}',
      intent: 'x',
    });
    assert.match(h.source, /\\cite\{odum\}/);
  });
});

describe('addReference', () => {
  const NEW = '@article{rossi, title={Wholes}, year={2001}}';
  const add = (h: ReturnType<typeof host>, args: object) =>
    run<LatexAddReferenceResult>(h, 'addReference', args);

  test('adds the entry to the document’s .bib file', async () => {
    const h = host();
    assert.deepEqual(await add(h, { bibtex: ` ${NEW}\n` }), {
      key: 'rossi',
      file: 'refs.bib',
    });
    assert.equal(h.bib.refs, `${BIB}\n\n${NEW}\n`);
    assert.deepEqual(h.added, [['rossi', 'refs']]);
    // And now it can be cited.
    await run(h, 'applyEdit', {
      quote: 'for it',
      replacement: '\\cite{rossi}',
      intent: 'x',
    });
  });

  test('starts the file the document names, or refs.bib', async () => {
    const named = host(DOC, {});
    assert.equal((await add(named, { bibtex: NEW })).file, 'refs.bib');
    assert.equal(named.bib.refs, `${NEW}\n`);
    const none = host('Just text.', {});
    assert.equal((await add(none, { bibtex: NEW })).file, 'references.bib');
  });

  test('refuses what isn’t one readable entry, and a key already used', async () => {
    const h = host();
    const no = (bibtex: string, why: RegExp) =>
      refused(add(h, { bibtex }), 'refused', why);
    await no('Rossi 2001', /one BibTeX entry/);
    await no(`${NEW}\n${BIB}`, /one BibTeX entry/);
    await no('@article{rossi, title={Wholes', /one BibTeX entry/);
    await no('@misc{ODUM, title={Other}}', /already has ODUM/);
    assert.deepEqual(h.added, []);
  });
});
