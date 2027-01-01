/**
 * Finding papers in the browser (ADR 0057): the open indexes, the chat's
 * model, and the references library.
 */
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import { entryFromCsl } from '../references/lookup.ts';
import { zoteroPluginActions } from '../references/zotero-plugin-service.ts';
import { bibliographyFiles } from '../render/bibliography.ts';
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import {
  citationServices,
  workspaceActions,
} from '../workspace/workspace-service.ts';
import { askModel, modelName } from './ask-model.ts';
import { PaperFinder } from './finder.ts';
import { libraryKeyOf } from './paper.ts';
import type { Paper } from './paper.ts';
import { paperToCsl, zoteroRecord } from './paper-entry.ts';
import { paperIndex } from './recall/recall-service.ts';

/** Where a found paper goes: the document's first .bib in the library. */
export const targetFile = (): string =>
  bibliographyFiles(documentStore.getState().source).find(
    (f) => f in bibStore.getState().sources
  ) ?? 'references';

/** Its key in the library, or ''. */
export const libraryKey = (paper: Paper) =>
  libraryKeyOf(bibStore.getState().sources, paper);

/**
 * With a DOI, the record comes from doi.org like any other reference
 * (ADR 0008): it is more complete than an index's. Returns the problem,
 * or ''.
 */
export async function addPaper(paper: Paper): Promise<string> {
  if (paper.doi)
    return (await workspaceActions.addReference(paper.doi, targetFile()))
      ? ''
      : bibStore.getState().status;
  try {
    const keys = new Set(
      Object.values(bibStore.getState().sources).flatMap((source) =>
        parseBibCached(source).entries.map((e) => e.key)
      )
    );
    const entry = entryFromCsl(paperToCsl(paper), keys);
    const put = await citationServices.add({
      ...entry,
      authors: '',
      year: paper.year,
      title: paper.title,
    });
    if (!put?.added) return '';
    bibStore.setState({
      status: `Added ${put.key} from ${paper.sources[0]}. It has no DOI, so check its details. Cite it with \\citep{${put.key}}.`,
    });
    return '';
  } catch {
    return 'That paper’s record could not be converted.';
  }
}

let openAlexKey = '';
/** Kept for this session only, like the zotero.org key (ADR 0009). */
export const setOpenAlexKey = (key: string) => {
  openAlexKey = key.trim();
};

export const indexKeys = () => (openAlexKey ? { openAlexKey } : {});

/** To the library; its abstract joins the index at once (its text later). */
export async function addAndIndex(paper: Paper): Promise<string> {
  const problem = await addPaper(paper);
  if (!problem)
    void paperIndex.remember(libraryKey(paper), paper.abstract).catch(() => {});
  return problem;
}

/** Its record in the library is the fuller one, so that is what is sent. */
async function addToZotero(paper: Paper) {
  const key = libraryKey(paper);
  const entry = Object.values(bibStore.getState().sources)
    .flatMap((source) => parseBibCached(source).entries)
    .find((e) => e.key === key);
  return zoteroPluginActions.addItem({ csl: zoteroRecord(paper, entry) });
}

export const paperFinder = new PaperFinder({
  fetch: (url, init) => fetch(url, init),
  keys: indexKeys,
  model: modelName,
  ask: askModel,
  add: addAndIndex,
  addToZotero,
});
