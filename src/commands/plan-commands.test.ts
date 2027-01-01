import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS } from './commands.ts';
import { runCommand } from './command.ts';
import { caller, fakeHost } from './fake-host.ts';
import { planRows } from '../plan/plan.ts';

const SRC = String.raw`\documentclass{article}
\begin{document}
\section{Introduction}
Words.
\section{System}\label{sec:sys}
\subsection{Solvers}
Words.
\subsection{Stores}
Words.
\end{document}
`;

async function setUp(source = SRC) {
  const host = await fakeHost(source);
  const run = (name: string, args: unknown, who = '') =>
    runCommand(COMMANDS, host, caller({ name: who }), name, args);
  const suggest = async (title: string, where: object = {}) => {
    const r = await run('section_suggest', { title, about: 'It.', ...where });
    assert.ok(r.ok, r.ok ? '' : r.message);
    const id = (r.value as { thread_id: string }).thread_id;
    const t = host.comments.store.getState().threads.find((x) => x.id === id)!;
    assert.equal(t.messages[0].role, 'plan');
    return id;
  };
  const why = async (name: string, args: object) => {
    const r = await run(name, args);
    assert.ok(!r.ok);
    return r.message;
  };
  const threads = () => host.comments.store.getState().threads;
  const shown = () =>
    planRows(source, threads()).map(
      (r) => `${'  '.repeat(r.level - 1)}${r.thread ? '+' : ''}${r.title}`
    );
  return { host, run, suggest, why, threads, shown };
}

describe('suggesting sections for the plan (ADR 0084)', () => {
  test('after a section, in one, at the start, and at the end', async () => {
    const { suggest, shown } = await setUp();
    await suggest('Methods', { after: 'section:introduction' });
    await suggest('Costs', { inside: 'label:sec:sys' });
    await suggest('Aims', { inside: 'section:introduction' });
    await suggest('Preface', { after: 'start' });
    await suggest('Limits');
    assert.deepEqual(shown(), [
      '+Preface',
      'Introduction',
      '  +Aims',
      '+Methods',
      'System',
      '  Solvers',
      '  Stores',
      '  +Costs',
      '+Limits',
    ]);
  });

  test('after or in one it suggested before, by its thread', async () => {
    const { suggest, shown, threads } = await setUp();
    const cases = await suggest('Cases', { after: 'section:introduction' });
    const setupId = await suggest('Setup', { inside: cases });
    await suggest('Results', { after: setupId });
    await suggest('Limits', { after: cases });
    assert.deepEqual(shown().slice(1, 5), [
      '+Cases',
      '  +Setup',
      '  +Results',
      '+Limits',
    ]);
    const t = threads().find((x) => x.id === cases)!;
    assert.equal(t.messages[0].text, 'New section: Cases\nIt.');
    assert.equal(t.anchor.quote, '\\section{Introduction}');
  });

  test('in a document without sections', async () => {
    const { suggest, shown } = await setUp(
      '\\begin{document}\nWords.\n\\end{document}'
    );
    await suggest('Introduction');
    assert.deepEqual(shown(), ['+Introduction']);
    const { why } = await setUp('Only words.');
    assert.match(
      await why('section_suggest', { title: 'A', about: 'b' }),
      /no \\begin\{document\}/
    );
  });

  test('refused: twice, an unknown place, too deep, a title LaTeX can’t set', async () => {
    const { suggest, why } = await setUp();
    const bad = (args: object) =>
      why('section_suggest', { title: 'New', about: 'b', ...args });
    assert.match(await bad({ title: 'solvers' }), /already in the document/);
    await suggest('Costs');
    assert.match(await bad({ title: 'Costs' }), /already suggested/);
    assert.match(await bad({ after: 'section:none' }), /get_outline/);
    assert.match(
      await bad({ after: 'start', inside: 'label:sec:sys' }),
      /not both/
    );
    const deep = await suggest('Deep', { inside: 'section:solvers' });
    assert.match(await bad({ inside: deep }), /too deep/);
    assert.match(await bad({ title: 'Open {' }), /braces/);
  });

  test('changed after the author replied, until it is settled', async () => {
    const { host, run, suggest, why, threads } = await setUp();
    const id = await suggest('Costs');
    const r = await run('section_revise', { thread_id: id, title: 'Prices' });
    assert.ok(r.ok);
    const t = threads()[0];
    assert.equal(t.section!.title, 'Prices');
    assert.equal(t.section!.about, 'It.');
    assert.equal(t.messages.at(-1)!.text, 'Changed to: Prices\nIt.');
    await run('section_revise', { thread_id: id, about: 'Per year.' }, 'Codex');
    assert.equal(threads()[0].section!.about, 'Per year.');
    assert.match(threads()[0].messages.at(-1)!.text, /^Codex: Changed to/);
    assert.match(
      await why('section_revise', { thread_id: id, title: '}' }),
      /braces/
    );
    await host.comments.resolve(id, true, 'you');
    assert.match(
      await why('section_revise', { thread_id: id, title: 'X' }),
      /not a suggested section/
    );
  });

  test('comments_list says which comments are suggested sections', async () => {
    const { run, suggest } = await setUp();
    await suggest('Costs');
    const r = await run('comments_list', {});
    assert.ok(r.ok);
    const [t] = (r.value as { threads: Record<string, unknown>[] }).threads;
    assert.equal(t.suggestedSection, 'Costs');
  });
});
