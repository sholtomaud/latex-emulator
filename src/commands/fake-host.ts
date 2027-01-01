/** An app in memory, for the commands' tests. */
import {
  CommentsController,
  MemoryThreads,
} from '../comments/comments-controller.ts';
import { analyze } from '../latex/analyze.ts';
import { CiteChecker } from '../references/cite-check.ts';
import { currentKeyEdits, planMerge } from '../references/duplicates.ts';
import { entryWork } from '../references/same-work.ts';
import { renderDocument } from '../render/render-document.ts';
import type { Caller } from './command.ts';
import type { CommandHost, PreparedEdit } from './host.ts';

export const BIB = `@book{odum_environmental_1996, author = {Odum, Howard}, title = {Environmental Accounting}, year = {1996}}`;

export const ROSSI = {
  type: 'book',
  title: 'Wholes',
  author: [{ family: 'Rossi', given: 'A.' }],
  issued: { 'date-parts': [[2001]] },
};

export const caller = (over: Partial<Caller> = {}): Caller => ({
  name: 'Claude Code',
  document: 'edit',
  library: 'edit',
  denied: 'Ask the author.',
  ...over,
});

export interface FakeHost extends CommandHost {
  source: string;
  suggested: (PreparedEdit & { by: string })[];
  zoteroCalls: { name: string; args: unknown }[];
  bib: Record<string, string>;
}

/** Zotero has Rossi 2001; a search starting "offline" has no connection. */
export async function fakeHost(
  source: string,
  over: Partial<CommandHost> = {}
): Promise<FakeHost> {
  let n = 0;
  const comments = new CommentsController({
    store: new MemoryThreads(),
    newId: () => `t${++n}`,
    now: () => 1000,
  });
  await comments.openDocument('d1', source);
  const put = (e: PreparedEdit) => {
    host.source =
      host.source.slice(0, e.start) + e.text + host.source.slice(e.end);
  };
  const host: FakeHost = {
    source,
    suggested: [],
    zoteroCalls: [],
    bib: { references: BIB },
    document: () => ({ name: 'Paper', source: host.source }),
    comments,
    citations: new CiteChecker({
      sources: () => host.bib,
      search: async (q) =>
        q.startsWith('offline')
          ? null
          : {
              ok: true,
              hits: q.startsWith('Rossi')
                ? [
                    {
                      title: 'Wholes',
                      creators: 'Rossi',
                      year: '2001',
                      csl: ROSSI,
                    },
                  ]
                : [],
            },
      add: async (item) => {
        host.bib = {
          ...host.bib,
          references: `${host.bib.references}\n${item.text}`,
        };
      },
    }),
    bibFiles: () => host.bib,
    lookup: async (input) =>
      input.startsWith('10.')
        ? { ok: true, key: 'new_2020', text: '@misc{new_2020,}', from: 'doi' }
        : input.startsWith('http')
          ? { ok: true, key: 'web', text: '@misc{web,}', from: 'url' }
          : { ok: false, message: `doi.org has no record of ${input}.` },
    addEntry: async (key, text) => {
      const same = entryWork(host.bib, text);
      if (same) return { ...same, added: false };
      host.bib = {
        ...host.bib,
        references: `${host.bib.references}\n${text}`,
      };
      return { key, file: 'references', added: true };
    },
    mergeReferences: async (pair) => {
      const plan = planMerge(host.bib, host.source, pair);
      if (typeof plan === 'string') return plan;
      host.bib = { ...host.bib, ...plan.files };
      const edits = currentKeyEdits(host.source, host.bib);
      return { merged: plan.merged, citations: edits.length };
    },
    zotero: async (name, args) => {
      host.zoteroCalls.push({ name, args });
      return name === 'zettel_create'
        ? { ok: true, result: { zettel: { id: '1', key: 'K', title: 'T' } } }
        : { ok: false, message: 'Zotero: no zettel 9.' };
    },
    recall: async () => [],
    suggest(e, by) {
      put(e);
      host.suggested.push({ ...e, by });
      return `g${host.suggested.length}`;
    },
    edit(e) {
      put(e);
      return true;
    },
    findings: async (text) => ({
      diagnostics: [
        ...analyze(text).diagnostics,
        ...renderDocument(text, { bibFiles: host.bib }).renderDiagnostics,
      ],
      complete: true,
    }),
    render: async (text) =>
      renderDocument(text, { bibFiles: host.bib, today: new Date(0) }).tree,
    layout: () => ({ lines: host.source.length, estimated_pages: 1 }),
    saveVersion: async (bump) => ({ version: `next ${bump}`, created: true }),
    ...over,
  };
  return host;
}
