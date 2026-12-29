/**
 * Timestamps and deposits of a document's versions (ADRs 0060, 0061), one
 * step at a time: nothing here runs unless the author asked for it. The
 * network, the records and the version's files are passed in, so this is
 * tested in Node; deposit-service.ts wires it to the browser.
 */
import { findItem } from '../archive/item.ts';
import { Store } from '../core/store.ts';
import { toHex } from './bytes.ts';
import { missing, zenodoMetadata } from './details.ts';
import type { Details, VersionFacts } from './details.ts';
import type { ProvenanceRecords } from './provenance-records.ts';
import { lastPublished } from './record.ts';
import type { Deposit, VersionProof } from './record.ts';
import { requestTimestamp } from './timestamp.ts';
import type { EvidenceFile } from './timestamp.ts';
import {
  findDeposit,
  linkArticle,
  publish,
  putFile,
  setMetadata,
  startDraft,
} from './zenodo.ts';
import type { Deposition, ZenodoDeps } from './zenodo.ts';

export interface DepositVersion extends VersionFacts {
  id: string;
  documentId: string;
}

export interface DepositorDeps {
  records: ProvenanceRecords;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  random: () => Uint8Array;
  now: () => number;
  token: (sandbox: boolean) => Promise<string>;
  /** The version's files, for a repository. */
  files: (v: DepositVersion) => Promise<EvidenceFile[]>;
}

export interface DepositorState {
  /** What it is doing ('' when nothing). */
  busy: string;
  /** What the last step did. */
  status: string;
  /** Why it couldn't. */
  problem: string;
}

export class Depositor {
  readonly store = new Store<DepositorState>({
    busy: '',
    status: '',
    problem: '',
  });
  private deps: DepositorDeps;

  constructor(deps: DepositorDeps) {
    this.deps = deps;
  }

  clear() {
    if (!this.store.getState().busy)
      this.store.setState({ status: '', problem: '' });
  }

  timestamp(v: DepositVersion): Promise<boolean> {
    return this.step('Asking the timestamp authority…', async () => {
      const timestamp = await requestTimestamp(v.sha256, this.deps);
      await this.deps.records.setProof(v.documentId, v.id, { timestamp });
      return `v${v.version} is timestamped. Download the evidence and keep it with your files.`;
    });
  }

  /** Make the version's draft on Zenodo, or bring it up to date. */
  draft(
    v: DepositVersion,
    details: Details,
    sandbox: boolean
  ): Promise<boolean> {
    return this.step('Starting the draft on Zenodo…', async (say) => {
      const lacks = missing(details);
      if (lacks.length)
        throw new Error(`Zenodo needs ${lacks.join(' and ')} first.`);
      const { records } = this.deps;
      await records.setDetails(v.documentId, details);
      const zenodo = await this.zenodo(sandbox);
      const files = await this.deps.files(v);
      const record = await records.read(v.documentId);
      const old = record.versions[v.id]?.deposit;
      // A trial's draft isn't the real one's, and a published one is done.
      const same = old?.sandbox === sandbox ? old : undefined;
      // It may have been published or deleted on Zenodo's own page.
      const now = same ? await findDeposit(zenodo, same.id) : null;
      if (same && now?.published) {
        await this.keep(v, this.published(now, same));
        throw new Error('This version is published already. Save a new one.');
      }
      let deposit: Deposit;
      if (same && now) deposit = same;
      else {
        const started = await startDraft(
          zenodo,
          lastPublished(record, sandbox)?.id
        );
        deposit = this.depositOf(started, sandbox, []);
        // Kept at once: if a later step fails, the next try goes on with it.
        await this.keep(v, deposit);
      }
      const described = await setMetadata(
        zenodo,
        deposit.id,
        zenodoMetadata(details, v)
      );
      deposit = {
        ...deposit,
        doi: described.doi || deposit.doi,
        url: described.url || deposit.url,
        bucket: described.bucket || deposit.bucket,
      };
      for (const [i, file] of files.entries()) {
        say(`Sending ${file.path} (${i + 1} of ${files.length})…`);
        await putFile(zenodo, deposit.bucket, file);
        deposit = withFile(deposit, file.path);
      }
      await this.keep(v, deposit);
      return `The draft is on Zenodo, and its DOI is reserved: ${deposit.doi}. Nobody else can see it yet.`;
    });
  }

  addFile(v: DepositVersion, file: EvidenceFile): Promise<boolean> {
    return this.step(`Sending ${file.path}…`, async () => {
      const deposit = await this.open(v);
      await putFile(await this.zenodo(deposit.sandbox), deposit.bucket, file);
      await this.keep(v, withFile(deposit, file.path));
      return `${file.path} is in the draft.`;
    });
  }

  publish(v: DepositVersion): Promise<boolean> {
    return this.step('Publishing on Zenodo…', async () => {
      const deposit = await this.open(v);
      const zenodo = await this.zenodo(deposit.sandbox);
      const now = await findDeposit(zenodo, deposit.id);
      if (!now) throw new Error('That draft is no longer on Zenodo.');
      // Published there, or by a try whose answer was lost.
      const done = this.published(
        now.published ? now : await publish(zenodo, deposit.id),
        deposit
      );
      await this.keep(v, done);
      return `Published: https://doi.org/${done.doi}`;
    });
  }

  /** Tell Zenodo which article this preprint became. */
  linkArticle(v: DepositVersion, doi: string): Promise<boolean> {
    return this.step('Changing the record on Zenodo…', async () => {
      const deposit = await this.proof(v, 'deposit');
      if (!deposit?.published) throw new Error('Publish the deposit first.');
      await linkArticle(await this.zenodo(deposit.sandbox), deposit.id, doi);
      const { details } = await this.deps.records.read(v.documentId);
      if (details)
        await this.deps.records.setDetails(v.documentId, {
          ...details,
          articleDoi: doi,
        });
      return `Zenodo’s record now links to the article, ${doi}.`;
    });
  }

  /** Look for the item the author uploaded, and keep where it is. */
  findItem(v: DepositVersion, id: string): Promise<boolean> {
    return this.step('Looking on archive.org…', async () => {
      const names = new Map<string, string>();
      for (const f of await this.deps.files(v)) {
        const bytes = f.bytes as Uint8Array<ArrayBuffer>;
        const sha1 = await crypto.subtle.digest('SHA-1', bytes);
        names.set(toHex(new Uint8Array(sha1)), f.path);
      }
      const same = await findItem(this.deps, id, names);
      if (!same)
        throw new Error(
          'That item isn’t there yet. It can take some minutes after the upload.'
        );
      if (!same.some((name) => name.endsWith('.tex')))
        throw new Error(
          `The item has no file that is exactly the .tex of v${v.version}. If you just uploaded it, wait a few minutes.`
        );
      const archive = { id, at: this.deps.now(), same };
      await this.deps.records.setProof(v.documentId, v.id, { archive });
      return `Found, with these files exactly as they are here: ${same.join(', ')}.`;
    });
  }

  private async open(v: DepositVersion): Promise<Deposit> {
    const deposit = await this.proof(v, 'deposit');
    if (!deposit || deposit.published)
      throw new Error('There is no draft to change.');
    return deposit;
  }

  private async proof<K extends keyof VersionProof>(
    v: DepositVersion,
    kind: K
  ): Promise<VersionProof[K]> {
    const record = await this.deps.records.read(v.documentId);
    return record.versions[v.id]?.[kind];
  }

  private keep = (v: DepositVersion, deposit: Deposit) =>
    this.deps.records.setProof(v.documentId, v.id, { deposit });

  private depositOf(d: Deposition, sandbox: boolean, files: string[]): Deposit {
    return {
      id: d.id,
      sandbox,
      doi: d.doi,
      conceptDoi: d.conceptDoi,
      url: d.url,
      bucket: d.bucket,
      published: d.published,
      at: this.deps.now(),
      files,
    };
  }

  private published = (d: Deposition, draft: Deposit): Deposit => ({
    ...this.depositOf(d, draft.sandbox, draft.files),
    doi: d.doi || draft.doi,
    url: d.url || draft.url,
    published: true,
  });

  private async zenodo(sandbox: boolean): Promise<ZenodoDeps> {
    const token = await this.deps.token(sandbox);
    if (!token)
      throw new Error(
        `Enter your ${sandbox ? 'Zenodo Sandbox' : 'Zenodo'} token first.`
      );
    return { fetch: this.deps.fetch, token, sandbox };
  }

  /** One step at a time, its outcome in the store. */
  private async step(
    busy: string,
    run: (say: (busy: string) => void) => Promise<string>
  ): Promise<boolean> {
    if (this.store.getState().busy) return false;
    this.store.setState({ busy, status: '', problem: '' });
    try {
      const status = await run((b) => this.store.setState({ busy: b }));
      this.store.setState({ busy: '', status });
      return true;
    } catch (e) {
      this.store.setState({
        busy: '',
        problem: e instanceof Error ? e.message : String(e),
      });
      return false;
    }
  }
}

const withFile = (d: Deposit, name: string): Deposit => ({
  ...d,
  files: [...d.files.filter((f) => f !== name), name],
});
