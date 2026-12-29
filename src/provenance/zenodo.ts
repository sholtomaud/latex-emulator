/**
 * Zenodo's deposit API (ADR 0060), as documented at
 * https://developers.zenodo.org/ (read December 2026). A deposit is a draft
 * with its DOI reserved until it is published; publishing can't be undone.
 * Pure; the fetch is passed in.
 */
import type { EvidenceFile } from './timestamp.ts';

export const ZENODO = 'https://zenodo.org';
/** For trying it out: its DOIs aren't real and it is emptied now and then. */
export const SANDBOX = 'https://sandbox.zenodo.org';

export interface ZenodoDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  token: string;
  sandbox: boolean;
  signal?: AbortSignal;
}

/** A deposition as Zenodo describes it, as far as the app needs. */
export interface Deposition {
  id: number;
  doi: string;
  /** The DOI of the paper, whatever its version; '' until published. */
  conceptDoi: string;
  published: boolean;
  /** Where the author sees it on Zenodo. */
  url: string;
  bucket: string;
  latestDraft: string;
  files: { id: string; name: string }[];
}

const obj = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function readDeposition(json: unknown): Deposition {
  const o = obj(json);
  const links = obj(o.links);
  const metadata = obj(o.metadata);
  if (typeof o.id !== 'number')
    throw new Error('Zenodo’s answer is not a deposit.');
  return {
    id: o.id,
    doi: str(o.doi) || str(obj(metadata.prereserve_doi).doi),
    conceptDoi: str(o.conceptdoi),
    published: o.submitted === true,
    url: str(links.html) || str(links.latest_html),
    bucket: str(links.bucket),
    latestDraft: str(links.latest_draft),
    files: (Array.isArray(o.files) ? o.files : []).flatMap((f: unknown) => {
      const { id, filename } = obj(f);
      return str(id) && str(filename)
        ? [{ id: str(id), name: str(filename) }]
        : [];
    }),
  };
}

/** What went wrong, in words the author can act on. */
export function zenodoProblem(status: number, body: unknown): string {
  if (status === 401)
    return 'Zenodo didn’t accept the token. Make a new one and enter it again.';
  if (status === 403)
    return 'The token may not do this. It needs the scopes deposit:write and deposit:actions.';
  if (status === 429)
    return 'Zenodo is getting too many requests. Wait a minute and try again.';
  if (status >= 500) return 'Zenodo is having trouble. Try again later.';
  const { message, errors } = obj(body);
  const details = (Array.isArray(errors) ? errors : [])
    .map((e: unknown) => {
      const { field, message: one, messages } = obj(e);
      const said =
        str(one) || (Array.isArray(messages) ? messages.join(' ') : '');
      return [str(field).replace(/^metadata\./, ''), said]
        .filter(Boolean)
        .join(': ');
    })
    .filter(Boolean);
  const said = [str(message), ...details].filter(Boolean).join(' ');
  return `Zenodo refused${said ? `: ${said}` : ` (status ${status}).`}`;
}

export class ZenodoError extends Error {
  readonly status: number;
  constructor(status: number, body: unknown) {
    super(zenodoProblem(status, body));
    this.status = status;
  }
}

async function call(
  deps: ZenodoDeps,
  method: string,
  address: string,
  body?: BodyInit
): Promise<unknown> {
  const base = deps.sandbox ? SANDBOX : ZENODO;
  const url = new URL(address, `${base}/api/`);
  // Addresses come from Zenodo's answers: the token goes nowhere else.
  if (url.origin !== base)
    throw new Error('Zenodo’s answer points to another site.');
  let res: Response;
  try {
    res = await deps.fetch(url.href, {
      method,
      headers: {
        authorization: `Bearer ${deps.token}`,
        ...(typeof body === 'string'
          ? { 'content-type': 'application/json' }
          : body
            ? { 'content-type': 'application/octet-stream' }
            : {}),
      },
      ...(body === undefined ? {} : { body }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: deps.signal,
    });
  } catch (cause) {
    throw new Error(
      `Couldn’t reach ${url.host}. If you are online, download the files instead and upload them on Zenodo’s own page.`,
      { cause }
    );
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ZenodoError(res.status, json);
  return json;
}

/** A preprint, seen from its article. */
export const ARTICLE = 'isPreviousVersionOf';

const at = (id: number, rest = '') => `deposit/depositions/${id}${rest}`;

/** A deposit as it is now, or null when it was deleted. */
export const findDeposit = (
  deps: ZenodoDeps,
  id: number
): Promise<Deposition | null> =>
  call(deps, 'GET', at(id)).then(readDeposition, (e: unknown) => {
    if (e instanceof ZenodoError && [404, 410].includes(e.status)) return null;
    throw e;
  });

/**
 * A draft to put files in: a new deposit, or the next version of the one
 * with this id (which keeps the paper's one concept DOI).
 */
export async function startDraft(
  deps: ZenodoDeps,
  previous?: number
): Promise<Deposition> {
  if (previous === undefined)
    return readDeposition(
      await call(deps, 'POST', 'deposit/depositions', '{}')
    );
  // The answer is the published deposit; the draft is linked from it. A
  // draft left from before is that link too, and asking again is refused.
  const { latestDraft } = await call(
    deps,
    'POST',
    at(previous, '/actions/newversion')
  )
    .catch((e: unknown) =>
      call(deps, 'GET', at(previous)).then((old) => {
        if (readDeposition(old).latestDraft) return old;
        throw e;
      })
    )
    .then(readDeposition);
  const draft = readDeposition(await call(deps, 'GET', latestDraft));
  if (draft.published) throw new Error('Zenodo made no new draft.');
  // It starts with the last version's files.
  for (const f of draft.files)
    await call(deps, 'DELETE', at(draft.id, `/files/${f.id}`));
  return { ...draft, files: [] };
}

export const setMetadata = async (
  deps: ZenodoDeps,
  id: number,
  metadata: Record<string, unknown>
): Promise<Deposition> =>
  readDeposition(await call(deps, 'PUT', at(id), JSON.stringify({ metadata })));

/** A file of the same name is replaced. */
export async function putFile(
  deps: ZenodoDeps,
  bucket: string,
  file: EvidenceFile
): Promise<void> {
  await call(
    deps,
    'PUT',
    `${bucket}/${encodeURIComponent(file.path)}`,
    file.bytes as Uint8Array<ArrayBuffer>
  );
}

export const publish = async (
  deps: ZenodoDeps,
  id: number
): Promise<Deposition> =>
  readDeposition(await call(deps, 'POST', at(id, '/actions/publish')));

/**
 * Say which article a published deposit became. What it says already comes
 * from Zenodo, in case it was changed there; its files can't change.
 */
export async function linkArticle(
  deps: ZenodoDeps,
  id: number,
  doi: string
): Promise<Deposition> {
  const open = await call(deps, 'POST', at(id, '/actions/edit'));
  const metadata = obj(obj(open).metadata);
  const related = Array.isArray(metadata.related_identifiers)
    ? metadata.related_identifiers
    : [];
  try {
    await setMetadata(deps, id, {
      ...metadata,
      related_identifiers: [
        ...related.filter((r: unknown) => obj(r).identifier !== doi),
        { identifier: doi, relation: ARTICLE },
      ],
    });
    return await publish(deps, id);
  } catch (e) {
    // Leave it as it was, not half edited.
    await call(deps, 'POST', at(id, '/actions/discard')).catch(() => {});
    throw e;
  }
}
