/** Checking links from the browser (ADR 0061): what is wired to what. */
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import { workspaceActions } from '../workspace/workspace-service.ts';
import { LinkCheck } from './link-check.ts';
import { citedLinks } from './links.ts';
import type { CitedLink } from './links.ts';
import { isoDay } from './wayback.ts';

export const linkCheck = new LinkCheck(
  (url, init) => fetch(url, init),
  () => Date.now()
);

export const currentLinks = (): CitedLink[] =>
  citedLinks(documentStore.getState().source, bibStore.getState().sources);

/** The link's copy isn't the one its entries name. */
export function toKeep(link: CitedLink): boolean {
  const copy = linkCheck.store.getState().results[link.url]?.copy;
  return !!copy && link.entries.some((e) => e.archiveUrl !== copy.url);
}

/** Write the copy found in every entry that gives the link. */
export async function keepCopy(link: CitedLink): Promise<void> {
  const copy = linkCheck.store.getState().results[link.url]?.copy;
  if (!copy) return;
  for (const e of link.entries)
    await workspaceActions.setBibFields(e.file, e.key, {
      archiveurl: copy.url,
      archivedate: isoDay(copy.at),
    });
}
