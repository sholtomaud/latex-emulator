/**
 * A free, legal copy of a work (ADR 0059): from Unpaywall, or without the
 * email address Unpaywall asks for, from OpenAlex, which carries the same
 * locations. Only the DOI is sent (and that address). Pure.
 */
import { webUrl } from '../paper.ts';

export type OpenCopy =
  | {
      state: 'found';
      url: string;
      /** "preprint", "accepted manuscript" or '' for the published one. */
      version: string;
    }
  | { state: 'none' }
  | { state: 'failed'; by: string };

const VERSIONS: Record<string, string> = {
  submittedVersion: 'preprint',
  acceptedVersion: 'accepted manuscript',
};

export async function findOpenCopy(
  doi: string,
  {
    fetch,
    signal,
    email,
    openAlexKey,
  }: {
    fetch: (url: string, init: RequestInit) => Promise<Response>;
    signal: AbortSignal;
    email: string;
    openAlexKey?: string;
  }
): Promise<OpenCopy> {
  const by = email ? 'Unpaywall' : 'OpenAlex';
  const path = doi.split('/').map(encodeURIComponent).join('/');
  const url = email
    ? `https://api.unpaywall.org/v2/${path}?${new URLSearchParams({ email })}`
    : `https://api.openalex.org/works/doi:${path}?${new URLSearchParams({
        select: 'best_oa_location',
        ...(openAlexKey ? { api_key: openAlexKey } : {}),
      })}`;
  try {
    const res = await fetch(url, {
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (res.status === 404) return { state: 'none' };
    if (!res.ok) return { state: 'failed', by };
    const { best_oa_location: at } = (await res.json()) as {
      best_oa_location?: Record<string, unknown> | null;
    };
    const copy =
      webUrl(at?.url_for_pdf) ||
      webUrl(at?.pdf_url) ||
      webUrl(at?.url) ||
      webUrl(at?.landing_page_url);
    return copy
      ? {
          state: 'found',
          url: copy,
          version: VERSIONS[String(at?.version)] ?? '',
        }
      : { state: 'none' };
  } catch {
    return { state: 'failed', by };
  }
}
