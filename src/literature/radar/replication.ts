/**
 * When the overlap is intended (ADR 0058): the original study's data and
 * code, and words to frame a replication or an extension with. Pure.
 */
import { paperLink, plainText, webUrl } from '../paper.ts';
import type { Paper } from '../paper.ts';

export interface Material {
  /** "Dataset", "Software", "Code" … */
  kind: string;
  title: string;
  url: string;
}

const USEFUL = new Set([
  'Dataset',
  'Software',
  'ComputationalNotebook',
  'Workflow',
  'Model',
  'StudyRegistration',
]);
const REPOSITORY =
  /https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|osf\.io|zenodo\.org|bitbucket\.org)\/[^\s)\]}>,;"']+/gi;

/**
 * Data and code that name the study as related work in DataCite's records
 * (support.datacite.org/docs/api-queries), and repositories its abstract
 * links to. Only its DOI is sent.
 */
export async function findMaterials(
  original: Paper,
  fetch: (url: string, init: RequestInit) => Promise<Response>,
  signal: AbortSignal
): Promise<{ materials: Material[]; failed: boolean }> {
  const linked = [...original.abstract.matchAll(REPOSITORY)].map(([url]) => {
    const clean = url.replace(/[.:]+$/, '');
    return {
      kind: 'Code',
      title: clean.replace(/^https?:\/\/(?:www\.)?/, ''),
      url: clean,
    };
  });
  if (!original.doi) return { materials: linked, failed: false };
  try {
    const query = `relatedIdentifiers.relatedIdentifier:"${original.doi.replace(/["\\]/g, '')}"`;
    const res = await fetch(
      `https://api.datacite.org/dois?${new URLSearchParams({ query, 'page[size]': '25' })}`,
      { signal, credentials: 'omit', referrerPolicy: 'no-referrer' }
    );
    if (!res.ok) return { materials: linked, failed: true };
    const { data } = (await res.json()) as { data?: unknown };
    const deposited = (Array.isArray(data) ? data : []).flatMap((d) => {
      const a = d?.attributes;
      const kind = String(a?.types?.resourceTypeGeneral ?? '');
      const url = webUrl(paperLink({ ...original, doi: String(a?.doi ?? '') }));
      return USEFUL.has(kind) && a?.doi && url
        ? [{ kind, title: plainText(a.titles?.[0]?.title) || a.doi, url }]
        : [];
    });
    return { materials: [...deposited, ...linked], failed: false };
  } catch {
    return { materials: linked, failed: true };
  }
}

export type Repeat = 'direct' | 'conceptual' | 'extension';

/** A sentence to start from, in the author's voice, for them to complete. */
export function framing(kind: Repeat, key: string): string {
  const cite = `\\citet{${key}}`;
  switch (kind) {
    case 'direct':
      return `This paper reports a direct replication of ${cite}: we repeat the original design as closely as we can, and list every departure from it.`;
    case 'conceptual':
      return `This paper reports a conceptual replication of ${cite}: we test the same claim with a different design.`;
    case 'extension':
      return `This paper extends ${cite}: we first repeat the original result, and then ask where it stops holding.`;
  }
}
