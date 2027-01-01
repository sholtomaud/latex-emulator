import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS } from './commands.ts';
import { command, runCommand } from './command.ts';
import type { Caller, CommandResult } from './command.ts';
import { BIB, caller, fakeHost } from './fake-host.ts';
import type { CheckResult } from './check.ts';
import type { CommandHost } from './host.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';

const SRC = String.raw`\documentclass{article}
\begin{document}
\section{Methods}\label{sec:m}
Energy flows \cite{odum_environmental_1996}. Energy flows on.

See \ref{sec:m}.
\end{document}
`;

const call = (
  host: CommandHost,
  name: string,
  args: unknown = {},
  who: Partial<Caller> = {}
) => runCommand(COMMANDS, host, caller(who), name, args);

/** The value, or fail with why. */
const value = async <T = Record<string, never>>(r: Promise<CommandResult>) => {
  const x = await r;
  assert.ok(x.ok, x.ok ? '' : x.message);
  return x.value as T;
};
const refused = async (
  r: Promise<CommandResult>,
  code: string,
  why: RegExp
) => {
  const x = await r;
  assert.ok(!x.ok);
  assert.equal(x.code, code);
  assert.match(x.message, why);
};

describe('the command layer (#92)', () => {
  test('every command has its own name, a description and a closed schema', () => {
    const names = COMMANDS.map((c) => c.name);
    assert.equal(new Set(names).size, names.length);
    for (const c of COMMANDS) {
      assert.match(c.name, /^[a-z][a-z_]*$/);
      assert.ok(c.title && c.description, c.name);
      assert.equal(c.input.type, 'object');
      assert.equal(c.input.additionalProperties, false, c.name);
    }
  });

  test('a caller does only what it was allowed to', async () => {
    const host = await fakeHost(SRC);
    const edit = { quote: 'See', replacement: 'Cf.', intent: 'Shorter.' };
    await refused(
      call(host, 'get_source', {}, { document: 'none' }),
      'not-allowed',
      /^Ask the author\.$/
    );
    await refused(
      call(host, 'propose_edit', edit, { document: 'read' }),
      'not-allowed',
      /propose changes to this document/
    );
    await refused(
      call(host, 'apply_edit', edit, { document: 'propose' }),
      'not-allowed',
      /change this document/
    );
    await refused(
      call(host, 'zettel_create', { title: 'T' }, { library: 'read' }),
      'not-allowed',
      /Zotero library/
    );
    await refused(
      call(host, 'search_items', { query: 'x' }, { library: 'none' }),
      'not-allowed',
      /read the Zotero library/
    );
    assert.equal(host.source, SRC);
    assert.deepEqual(host.zoteroCalls, []);
    assert.ok((await call(host, 'get_source', {}, { document: 'read' })).ok);
  });

  test('unknown commands, wrong arguments and crashes are answers, not throws', async () => {
    const host = await fakeHost(SRC);
    await refused(call(host, 'rm_rf'), 'unknown-command', /rm_rf/);
    await refused(
      call(host, 'get_node', {}),
      'invalid-arguments',
      /id is required/
    );
    await refused(
      call(host, 'get_node', { id: 'x', y: 1 }),
      'invalid-arguments',
      /y is not a known/
    );
    const broken = command({
      name: 'broken',
      title: 'B',
      description: 'B',
      on: 'document',
      access: 'read',
      input: { type: 'object', properties: {}, additionalProperties: false },
      run: () => Promise.reject(new Error('boom')),
    });
    await refused(
      runCommand([broken], host, caller(), 'broken'),
      'failed',
      /boom/
    );
    await refused(
      call(await fakeHost(SRC, { document: () => null }), 'check'),
      'unavailable',
      /No document/
    );
  });
});

describe('reading', () => {
  test('get_outline, then get_node with the works it cites', async () => {
    const host = await fakeHost(SRC);
    const o = await value<{
      nodes: { id: string; children: { id: string }[] }[];
    }>(call(host, 'get_outline'));
    assert.equal(o.nodes[0].id, 'label:sec:m');
    const n = await value<{ text: string; cites: unknown[] }>(
      call(host, 'get_node', { id: o.nodes[0].children[0].id })
    );
    assert.match(n.text, /^Energy flows/);
    assert.deepEqual(n.cites, [
      {
        key: 'odum_environmental_1996',
        authors: 'Odum',
        year: '1996',
        title: 'Environmental Accounting',
      },
    ]);
    host.source = SRC.replace('odum_environmental_1996', 'nope');
    const m = await value<{ cites: unknown[] }>(
      call(host, 'get_node', { id: 'label:sec:m' })
    );
    assert.deepEqual(m.cites, [{ key: 'nope', missing: true }]);
    await refused(
      call(host, 'get_node', { id: 'label:x' }),
      'not-found',
      /label:x/
    );
  });

  test('get_source gives numbered lines, or some of them', async () => {
    const host = await fakeHost(SRC);
    assert.equal(
      await value<string>(
        call(host, 'get_source', { from_line: 2, to_line: 3 })
      ),
      '2| \\begin{document}\n3| \\section{Methods}\\label{sec:m}'
    );
  });

  test('check: findings by severity, undefined keys, unsupported commands', async () => {
    const host = await fakeHost(
      SRC.replace(
        'See',
        '\\foo{See} \\ref{no} \\cite{nope} \\begin{widget}w\\end{widget} {'
      )
    );
    const c = await value<CheckResult>(call(host, 'check'));
    assert.deepEqual(c.undefined_references, ['no']);
    // No \bibliography: nothing it cites is defined.
    assert.deepEqual(c.undefined_citations, [
      'odum_environmental_1996',
      'nope',
    ]);
    assert.deepEqual(c.unsupported, ['\\foo', 'widget']);
    assert.equal(c.findings[0].severity, 'error');
    assert.ok(c.counts.error >= 1 && c.counts.warning >= 4);
    const foo = c.findings.find((f) => f.code === 'syntax/unknown-command')!;
    assert.equal(foo.line, 6);
    assert.match(foo.text, /^\\foo/);
    assert.equal(c.rendered, undefined);
    assert.equal(c.pdflatex, null);
  });

  test('check: spelling is counted, and listed only when asked', async () => {
    const spell: Diagnostic = {
      range: { start: 0, end: 3 },
      severity: 'info',
      code: 'spell/unknown-word',
      message: 'Unknown',
      source: 'spell',
      fixes: [{ title: 'Known', edits: [] }],
    };
    const host = await fakeHost(SRC, {
      findings: async () => ({
        diagnostics: [spell],
        complete: false,
      }),
    });
    const c = await value<CheckResult>(call(host, 'check'));
    assert.deepEqual(
      [c.spelling, c.findings.length, c.complete],
      [1, 0, false]
    );
    const all = await value<CheckResult>(
      call(host, 'check', { spelling: true })
    );
    assert.deepEqual(all.findings[0].fixes, ['Known']);
  });

  test('export_project: the .tex and the entries it cites', async () => {
    const host = await fakeHost(
      SRC.replace('\\end{doc', '\\bibliography{references,gone}\\end{doc')
    );
    const p = await value<{
      files: { path: string; text: string }[];
      missing: string[];
    }>(call(host, 'export_project'));
    assert.deepEqual(
      p.files.map((f) => f.path),
      ['paper/paper.tex', 'paper/references.bib']
    );
    assert.match(p.files[1].text, /odum_environmental_1996/);
    assert.deepEqual(p.missing, ['gone.bib']);
  });
});

describe('editing', () => {
  const intent = 'The claim is unsupported.';

  test('propose_edit by quote: suggested with its intent, then checked', async () => {
    const host = await fakeHost(SRC);
    const r = await value<{
      status: string;
      change_id: string;
      check: CheckResult;
    }>(
      call(
        host,
        'propose_edit',
        { quote: 'See', replacement: 'Compare', intent },
        { document: 'propose' }
      )
    );
    assert.equal(r.status, 'proposed');
    assert.equal(r.change_id, 'g1');
    const [s] = host.suggested;
    assert.deepEqual(
      [s.quote, s.text, s.intent, s.by],
      ['See', 'Compare', intent, 'Claude Code']
    );
    assert.match(host.source, /Compare \\ref/);
    assert.deepEqual(r.check.rendered!.changes, [
      { change: 'changed', before: 'See 1.', after: 'Compare 1.' },
    ]);
    assert.equal(
      r.check.rendered!.after!.lines - r.check.rendered!.before!.lines,
      4
    );
  });

  test('by id: the rev it was read at, or nothing happens', async () => {
    const host = await fakeHost(SRC);
    const n = await value<{ id: string; rev: string; text: string }>(
      call(host, 'get_node', { id: 'label:sec:m' })
    );
    const replace = (rev?: string) =>
      call(host, 'propose_edit', {
        id: n.id,
        ...(rev ? { rev } : {}),
        replacement: '\\section{M}\\label{sec:m}',
        intent,
      });
    await refused(replace(), 'invalid-arguments', /rev/);
    host.source = host.source.replace('See', 'Look at');
    await refused(replace(n.rev), 'stale', /changed since you read it/);
    assert.equal(host.suggested.length, 0);
    const again = await value<{ rev: string }>(
      call(host, 'get_node', { id: n.id })
    );
    await value(replace(again.rev));
    assert.equal(host.suggested[0].text, '\\section{M}\\label{sec:m}');
    assert.match(host.source, /\\label\{sec:m\}\n\\end\{document\}/);
  });

  test('before or after a part: a paragraph of its own, and no rev needed', async () => {
    const host = await fakeHost(SRC);
    await value(
      call(host, 'propose_edit', {
        id: 'label:sec:m',
        place: 'after',
        replacement: 'Last.',
        intent,
      })
    );
    assert.match(host.source, /See \\ref\{sec:m\}\.\n\nLast\.\n\\end/);
    await value(
      call(host, 'propose_edit', {
        id: 'label:sec:m',
        place: 'before',
        replacement: 'First.',
        intent,
      })
    );
    assert.match(host.source, /\nFirst\.\n\n\\section/);
    await value(
      call(host, 'propose_edit', {
        quote: 'Last',
        place: 'after',
        replacement: ' one',
        intent,
      })
    );
    await value(
      call(host, 'propose_edit', {
        quote: 'Last one',
        place: 'before',
        replacement: 'The ',
        intent,
      })
    );
    assert.match(host.source, /The Last one\./);
  });

  test('refused: no target or two, an ambiguous or absent quote, no change', async () => {
    const host = await fakeHost(SRC);
    const go = (args: object) =>
      call(host, 'propose_edit', { replacement: 'x', intent, ...args });
    await refused(go({}), 'invalid-arguments', /either quote/);
    await refused(
      go({ quote: 'See', id: 'label:sec:m' }),
      'invalid-arguments',
      /either quote/
    );
    await refused(go({ quote: 'Energy flows' }), 'not-found', /2 times/);
    await refused(go({ quote: 'absent' }), 'not-found', /not found/);
    await refused(go({ quote: 'See', replacement: 'See' }), 'refused', /same/);
    await refused(
      go({ id: 'label:gone', rev: 'x' }),
      'not-found',
      /label:gone/
    );
    await refused(
      go({ quote: 'See', place: 'under' }),
      'invalid-arguments',
      /one of replace, before, after/
    );
    const n = await value<{ id: string; rev: string; text: string }>(
      call(host, 'get_node', { id: 'label:sec:m' })
    );
    await refused(
      go({ id: n.id, rev: n.rev, replacement: n.text }),
      'refused',
      /already/
    );
    assert.equal(host.source, SRC);
  });

  test('new citations must exist; one only Zotero has joins the library', async () => {
    const host = await fakeHost(SRC);
    const cite = (key: string) =>
      call(host, 'propose_edit', {
        quote: 'See',
        replacement: `\\cite{${key}} See`,
        intent,
      });
    await refused(
      cite('odum_environment_1996'),
      'refused',
      /Closest: odum_environmental_1996/
    );
    await value(cite('Rossi_wholes_2001'));
    assert.match(host.bib.references, /Rossi_wholes_2001/);
  });

  test('typing during the citation lookup: the edit lands where its text is now', async () => {
    const host = await fakeHost(SRC);
    const going = call(host, 'propose_edit', {
      quote: 'See',
      replacement: '\\cite{Rossi_wholes_2001} See',
      intent,
    });
    host.source = host.source.replace('Methods', 'Longer methods');
    await value(going);
    assert.match(
      host.source,
      /Longer methods[^]*\\cite\{Rossi_wholes_2001\} See/
    );
  });

  test('apply_edit changes it straight away; a read-only editor says so', async () => {
    const host = await fakeHost(SRC);
    const args = { quote: 'See', replacement: 'Cf.', intent };
    const r = await value<{ status: string }>(call(host, 'apply_edit', args));
    assert.equal(r.status, 'applied');
    assert.equal(host.suggested.length, 0);
    const locked = await fakeHost(SRC, {
      edit: () => false,
      suggest: () => null,
    });
    await refused(call(locked, 'apply_edit', args), 'unavailable', /read-only/);
    await refused(
      call(locked, 'propose_edit', args),
      'unavailable',
      /read-only/
    );
  });

  test('without a render, the check still comes', async () => {
    const host = await fakeHost(SRC, { render: async () => null });
    const r = await value<{ check: CheckResult }>(
      call(host, 'apply_edit', { quote: 'See', replacement: 'Cf.', intent })
    );
    assert.equal(r.check.rendered, undefined);
  });

  test('save_version', async () => {
    assert.deepEqual(await value(call(await fakeHost(SRC), 'save_version')), {
      version: 'next patch',
      created: true,
    });
    await refused(
      call(
        await fakeHost(SRC, { saveVersion: async () => null }),
        'save_version',
        { bump: 'minor' }
      ),
      'unavailable',
      /No version/
    );
  });
});

describe('comments and references', () => {
  test('an agent’s comments and replies carry its name', async () => {
    const host = await fakeHost(SRC);
    const { thread_id } = await value<{ thread_id: string }>(
      call(host, 'comment_add', { quote: 'See', text: 'Vague.' })
    );
    await value(call(host, 'comment_reply', { thread_id, text: 'Fixed.' }));
    const l = await value<{ threads: { messages: { text: string }[] }[] }>(
      call(host, 'comments_list')
    );
    assert.deepEqual(
      l.threads[0].messages.map((m) => m.text),
      ['Claude Code: Vague.', 'Claude Code: Fixed.']
    );
    await refused(
      call(host, 'comment_add', { quote: 'See', text: ' ' }),
      'refused',
      /empty/
    );
    await refused(
      call(host, 'comment_add', { quote: 'See', text: 'x', occurrence: 2 }),
      'not-found',
      /only 1/
    );
  });

  test('a reply can say that nothing is left to do: only its own comment closes', async () => {
    const host = await fakeHost(SRC);
    const at = { start: 0, end: 3, quote: SRC.slice(0, 3) };
    const mine = (await host.comments.add(at, 'Hm?', 'you'))!.id;
    const own = (await host.comments.add(at, 'Cut it.', 'review'))!.id;
    const reply = (thread_id: string) =>
      value(
        call(host, 'comment_reply', {
          thread_id,
          text: 'Fine.',
          finished: true,
        })
      );
    assert.equal(await reply(mine), 'Replied.');
    assert.equal(await reply(own), 'Replied, and closed.');
    const find = (id: string) =>
      host.comments.store.getState().threads.find((t) => t.id === id)!;
    assert.deepEqual(
      [find(mine).status, find(mine).messages[1].done, find(own).status],
      ['open', true, 'resolved']
    );
  });

  test('lookup_citation: the entry, or what Zotero has, or what is close', async () => {
    const host = await fakeHost(SRC);
    const e = await value<{
      state: string;
      file: string;
      fields: Record<string, string>;
    }>(call(host, 'lookup_citation', { key: 'odum_environmental_1996' }));
    assert.deepEqual(
      [e.state, e.file, e.fields.year],
      ['library', 'references.bib', '1996']
    );
    const z = await value<{ state: string; title: string }>(
      call(host, 'lookup_citation', { key: 'Rossi_wholes_2001' })
    );
    assert.deepEqual([z.state, z.title], ['zotero', 'Wholes']);
    const m = await value<{ state: string; closest: { key: string }[] }>(
      call(host, 'lookup_citation', { key: 'odum_environment_1996' })
    );
    assert.deepEqual(
      [m.state, m.closest[0].key],
      ['missing', 'odum_environmental_1996']
    );
  });

  test('recall_papers gives passages with the key to cite and the page', async () => {
    const asked: unknown[] = [];
    const host = await fakeHost(SRC, {
      recall: async (query, limit) => {
        asked.push([query, limit]);
        const paper = {
          key: 'light_2001',
          title: 'Light',
          authors: 'Lee',
          year: '2001',
        };
        return query === 'plants'
          ? [
              { ...paper, basis: 'text', text: 'Plants need it.', page: 4 },
              { ...paper, basis: 'abstract', text: 'On light.', page: null },
            ]
          : [];
      },
    });
    const cite = {
      key: 'light_2001',
      title: 'Light',
      authors: 'Lee',
      year: '2001',
    };
    // The papers are the library's: it doesn't take the document.
    assert.deepEqual(
      await value(
        call(host, 'recall_papers', { query: ' plants ' }, { document: 'none' })
      ),
      {
        passages: [
          { ...cite, from: 'full text', page: 4, text: 'Plants need it.' },
          { ...cite, from: 'abstract', text: 'On light.' },
        ],
      }
    );
    assert.match(
      await value<string>(
        call(host, 'recall_papers', { query: 'rocks', limit: 3 })
      ),
      /^No passage .*Ask your papers/
    );
    assert.deepEqual(asked, [
      ['plants', 8],
      ['rocks', 3],
    ]);
    await refused(
      call(host, 'recall_papers', { query: ' ' }),
      'invalid-arguments',
      /question or claim/
    );
    await refused(
      call(host, 'recall_papers', { query: 'x' }, { library: 'none' }),
      'not-allowed',
      /./
    );
  });

  test('references_duplicates lists them; references_merge makes one of each', async () => {
    const host = await fakeHost(SRC);
    assert.match(
      String(await value(call(host, 'references_duplicates'))),
      /No .bib file/
    );
    await refused(call(host, 'references_merge'), 'refused', /twice/);
    const again = BIB.replace('odum_environmental_1996', 'again');
    host.bib = { references: `${BIB}\n${again}` };
    const found = await value(call(host, 'references_duplicates'));
    assert.deepEqual(found, {
      duplicates: [
        {
          file: 'references.bib',
          title: 'Environmental Accounting',
          keep: 'odum_environmental_1996',
          drop: ['again'],
        },
      ],
    });
    await refused(
      call(host, 'references_merge', { keep: 'again' }),
      'invalid-arguments',
      /both/
    );
    await refused(
      call(host, 'references_merge', {}, { document: 'propose' }),
      'not-allowed',
      /./
    );
    const done = await value(
      call(host, 'references_merge', {
        keep: 'odum_environmental_1996',
        drop: 'again',
      })
    );
    assert.deepEqual(done, {
      merged: [
        {
          file: 'references',
          keep: 'odum_environmental_1996',
          drop: ['again'],
        },
      ],
      citations_to_update: 0,
    });
    assert.match(host.bib.references, /ids = \{again\}/);
  });

  test('verify_doi looks and adds nothing; add_reference adds', async () => {
    const host = await fakeHost(SRC);
    const before = host.bib;
    assert.deepEqual(await value(call(host, 'verify_doi', { doi: '10.1/x' })), {
      key: 'new_2020',
      bibtex: '@misc{new_2020,}',
    });
    assert.equal(host.bib, before);
    assert.deepEqual(
      await value(call(host, 'add_reference', { doi: '10.1/x' })),
      { key: 'new_2020', file: 'references.bib' }
    );
    assert.match(host.bib.references, /new_2020/);
    const known = await fakeHost(SRC, {
      lookup: async () => ({
        ok: true,
        key: 'again',
        text: BIB.replace('odum_environmental_1996', 'again'),
        from: 'doi',
      }),
    });
    assert.deepEqual(
      await value(call(known, 'add_reference', { doi: '10.1/x' })),
      {
        key: 'odum_environmental_1996',
        file: 'references.bib',
        already_there: true,
      }
    );
    for (const name of ['verify_doi', 'add_reference']) {
      await refused(call(host, name, { doi: 'zzz' }), 'not-found', /no record/);
      await refused(
        call(host, name, { doi: 'https://example.org' }),
        'refused',
        /not a DOI/
      );
    }
  });
});
