/**
 * Has a cited work been retracted (ADR 0039)? Asked of Crossref, whose
 * records carry the publishers' notices and Retraction Watch's data: a
 * retracted work's own record lists its notices in `updated-by`
 * (crossref.org/documentation/retrieve-metadata/retraction-watch).
 * Only the DOI is sent. Pure: fetch is passed in.
 */

export type RetractionCheck =
  | {
      state: 'flagged';
      kind: 'retracted' | 'concern';
      /** The notice's DOI ('' when Crossref has none). */
      notice: string;
      /** YYYY-MM-DD, or less, or ''. */
      date: string;
      /** Who says so. */
      source: string;
    }
  | { state: 'clear' }
  /** Crossref has no record of it (a DataCite DOI, for one). */
  | { state: 'unknown' }
  | { state: 'failed' };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

interface Update {
  type?: unknown;
  DOI?: unknown;
  source?: unknown;
  updated?: { 'date-parts'?: unknown };
}

function kindOf(type: unknown): 'retracted' | 'concern' | null {
  const t = String(type).toLowerCase();
  if (/retract|withdraw|remov/.test(t)) return 'retracted';
  return /concern/.test(t) ? 'concern' : null;
}

function dateOf(u: Update): string {
  const parts = u.updated?.['date-parts'];
  const first: unknown = Array.isArray(parts) ? parts[0] : null;
  return Array.isArray(first)
    ? first
        .filter((n) => typeof n === 'number')
        .map((n) => String(n).padStart(2, '0'))
        .join('-')
    : '';
}

export async function checkRetraction(
  doi: string,
  fetch: Fetch,
  signal: AbortSignal
): Promise<RetractionCheck> {
  let updates: Update[];
  try {
    const path = doi.split('/').map(encodeURIComponent).join('/');
    const res = await fetch(`https://api.crossref.org/v1/works/${path}`, {
      signal,
      credentials: 'omit',
    });
    if (res.status === 404) return { state: 'unknown' };
    if (!res.ok) return { state: 'failed' };
    const list = (
      (await res.json()) as { message?: { 'updated-by'?: unknown } }
    ).message?.['updated-by'];
    updates = Array.isArray(list) ? list : [];
  } catch {
    return { state: 'failed' };
  }
  for (const kind of ['retracted', 'concern'] as const) {
    const u = updates.find((x) => kindOf(x?.type) === kind);
    if (u)
      return {
        state: 'flagged',
        kind,
        notice: typeof u.DOI === 'string' ? u.DOI : '',
        date: dateOf(u),
        source:
          u.source === 'retraction-watch'
            ? 'Retraction Watch'
            : 'the publisher',
      };
  }
  return { state: 'clear' };
}

/** Publishers retitle retracted papers: "RETRACTED: …", "Retracted article: …". */
export const retractedInTitle = (title: string) =>
  /^\W*(retracted|withdrawn)(\s+(article|paper|chapter))?\s*[:\]]/i.test(title);
