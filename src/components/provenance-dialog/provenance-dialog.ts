import {
  itemAddress,
  parseItem,
  suggestedId,
  uploadAddress,
} from '../../archive/item.ts';
import { ARCHIVE, isoDay } from '../../archive/wayback.ts';
import { BaseComponent } from '../../core/base-component.ts';
import {
  KINDS,
  LICENCES,
  creatorsText,
  parseCreators,
  parseDoi,
  parseList,
} from '../../provenance/details.ts';
import type { Details } from '../../provenance/details.ts';
import type { DepositVersion } from '../../provenance/depositor.ts';
import {
  provenanceRecords,
  setTimestampsEvery,
  timestampsEvery,
} from '../../provenance/provenance-service.ts';
import type { Deposit, VersionProof } from '../../provenance/record.ts';
import { proves, utc } from '../../provenance/timestamp.ts';
import { appVault } from '../../storage/app-vault.ts';
import { rememberWhere } from '../../storage/vault.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import template from './provenance-dialog.html?raw';
import style from './provenance-dialog.css?raw';

type Service = typeof import('../../provenance/deposit-service.ts');

/**
 * What one version can prove (ADRs 0060, 0061): its trusted timestamp, its
 * Zenodo deposit from draft to DOI, and its copy at the Internet Archive.
 */
export class ProvenanceDialogComponent extends BaseComponent {
  static tagName = 'provenance-dialog';
  dialog!: HTMLDialogElement;
  service: Service | null = null;
  version: DepositVersion | null = null;

  constructor() {
    super(template, style);
  }

  $<T extends HTMLElement>(selector: string): T {
    return this.querySelector<T>(selector)!;
  }

  init() {
    this.dialog = this.$('dialog');
    const fill = (selector: string, options: [string, string][]) =>
      this.$(selector).append(
        ...options.map(([value, name]) => {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = name;
          return option;
        })
      );
    fill('.proof-kind', KINDS);
    fill('.proof-licence', LICENCES);
    this.on('.proof-close', () => this.dialog.close());
    // No secret stays in the page once the dialog is gone.
    this.dialog.addEventListener('close', () => {
      this.$<HTMLInputElement>('.proof-token').value = '';
      this.version = null;
    });
    this.on('.proof-stamp', (s, v) => s.depositor.timestamp(v));
    this.on('.proof-evidence', (s, v) => s.downloadEvidence(v));
    this.on('.proof-files', (s, v) => s.downloadFiles(v));
    this.on('.proof-print', (_s, v) => workspaceActions.preprint(v.id));
    this.on('.proof-cite', (s, v) => s.addToLibrary(v));
    this.on('.proof-publish', async (s, v) => {
      await this.useToken(s, !!this.deposit()?.sandbox);
      await s.depositor.publish(v);
    });
    this.on('.proof-link', async (s, v) => {
      const doi = parseDoi(this.$<HTMLInputElement>('.proof-article').value);
      if (!doi) {
        s.depositor.store.setState({
          problem: 'Enter the DOI of the published article.',
        });
        this.$('.proof-article').focus();
        return;
      }
      await this.useToken(s, !!this.deposit()?.sandbox);
      await s.depositor.linkArticle(v, doi);
    });
    const every = this.$<HTMLInputElement>('.proof-every');
    every.addEventListener('change', () => setTimestampsEvery(every.checked));
    this.$('.proof-details').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.draft();
    });
    this.on('.proof-item-files', (s, v) => s.downloadFiles(v));
    // Filled in from the form as it is when the link is followed.
    const upload = this.$<HTMLAnchorElement>('.proof-upload');
    const fillIn = (e: Event) => {
      const details = this.readDetails();
      if (!details || !this.version) return e.preventDefault();
      const deposit = this.deposit();
      upload.href = uploadAddress(
        details,
        this.version,
        deposit?.sandbox ? '' : (deposit?.doi ?? '')
      );
      const id = this.$<HTMLInputElement>('.proof-item-id');
      id.value ||= itemAddress(suggestedId(details.title, this.version));
    };
    upload.addEventListener('click', fillIn);
    upload.addEventListener('auxclick', fillIn);
    this.$('.proof-find').addEventListener('submit', (e) => {
      e.preventDefault();
      const { service, version } = this;
      const id = parseItem(this.$<HTMLInputElement>('.proof-item-id').value);
      if (!id)
        this.refuse(
          'Enter the item’s address on archive.org.',
          '.proof-item-id'
        );
      else if (service && version) void service.depositor.findItem(version, id);
    });
    const sandbox = this.$<HTMLInputElement>('.proof-sandbox');
    sandbox.addEventListener('change', () => void this.showToken());
    const sure = this.$<HTMLInputElement>('.proof-sure');
    sure.addEventListener('change', () => this.show());
    const pdf = this.$<HTMLInputElement>('.proof-pdf');
    pdf.addEventListener('change', async () => {
      const [file] = pdf.files ?? [];
      const { service, version } = this;
      if (!file || !service || !version) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      pdf.value = '';
      await this.useToken(service, !!this.deposit()?.sandbox);
      await service.depositor.addFile(version, { path: file.name, bytes });
    });
    provenanceRecords.store.addEventListener('change', () => this.show());
  }

  /** A button that acts on the version shown. */
  on(
    selector: string,
    act: (service: Service, version: DepositVersion) => unknown
  ) {
    this.$(selector).addEventListener('click', () => {
      if (this.service && this.version) void act(this.service, this.version);
    });
  }

  async open(versionId: string) {
    if (!this.service) {
      this.service = await import('../../provenance/deposit-service.ts');
      this.service.depositor.store.addEventListener('change', () =>
        this.show()
      );
    }
    this.version = this.service.versionOf(versionId);
    if (!this.version || this.dialog.open) return;
    this.service.depositor.clear();
    this.$<HTMLInputElement>('.proof-every').checked = timestampsEvery();
    const d = this.service.detailsOf(this.version);
    const set = (selector: string, value: string) =>
      (this.$<HTMLInputElement>(selector).value = value);
    set('.proof-name', d.title);
    set('.proof-authors', creatorsText(d.creators));
    set('.proof-abstract', d.abstract);
    set('.proof-keywords', d.keywords.join(', '));
    set('.proof-kind', d.kind);
    set('.proof-licence', d.licence);
    set('.proof-communities', d.communities.join(', '));
    set('.proof-article', d.articleDoi);
    const item = this.proof().archive;
    set('.proof-item-id', item ? itemAddress(item.id) : '');
    this.$<HTMLAnchorElement>('.proof-upload').href = `${ARCHIVE}/upload/`;
    this.$<HTMLInputElement>('.proof-sure').checked = false;
    this.$<HTMLInputElement>('.proof-sandbox').checked =
      this.deposit()?.sandbox ?? false;
    this.show();
    this.dialog.showModal();
    await this.showToken();
  }

  proof(): VersionProof {
    const { record } = provenanceRecords.store.getState();
    return record?.versions[this.version?.id ?? ''] ?? {};
  }

  deposit(): Deposit | undefined {
    return this.proof().deposit;
  }

  /** The remembered token, for the site chosen. */
  async showToken() {
    const sandbox = this.$<HTMLInputElement>('.proof-sandbox').checked;
    const site = sandbox ? 'sandbox.zenodo.org' : 'zenodo.org';
    this.$<HTMLAnchorElement>('.proof-token-link').href =
      `https://${site}/account/settings/applications/`;
    const remember = this.$('.proof-remember');
    remember.hidden = !appVault.canRemember;
    remember.querySelector('span')!.textContent =
      `Remember ${rememberWhere(appVault.how)}`;
    const box = remember.querySelector('input')!;
    const field = this.$<HTMLInputElement>('.proof-token');
    // Only what this session has read: never make the browser ask by opening.
    const saved = appVault.cached(sandbox ? 'zenodo-sandbox' : 'zenodo');
    box.checked = !!saved;
    field.value = saved ?? '';
    field.placeholder =
      saved === undefined && appVault.canRemember
        ? 'Empty: the remembered one, if any'
        : '';
  }

  /** Take up the token that was typed, if one was. */
  async useToken(service: Service, sandbox: boolean) {
    const token = this.$<HTMLInputElement>('.proof-token').value.trim();
    const remember = this.$<HTMLInputElement>('.proof-remember input').checked;
    if (token) await service.setToken(sandbox, token, remember);
  }

  refuse(problem: string, selector: string): null {
    this.service?.depositor.store.setState({ problem, status: '' });
    this.$(selector).focus();
    return null;
  }

  /** What the form says, or null once it has said what is wrong. */
  readDetails(): Details | null {
    const read = (selector: string) =>
      this.$<HTMLInputElement>(selector).value.trim();
    const authors = parseCreators(read('.proof-authors'));
    if (!authors.ok) return this.refuse(authors.message, '.proof-authors');
    const articleDoi = parseDoi(read('.proof-article'));
    if (articleDoi === null)
      return this.refuse('That is not a DOI.', '.proof-article');
    return {
      title: read('.proof-name'),
      creators: authors.creators,
      abstract: read('.proof-abstract'),
      keywords: parseList(read('.proof-keywords')),
      licence: read('.proof-licence'),
      kind: read('.proof-kind'),
      communities: parseList(read('.proof-communities')),
      articleDoi,
    };
  }

  async draft() {
    const { service, version } = this;
    const details = this.readDetails();
    if (!service || !version || !details) return;
    const sandbox = this.$<HTMLInputElement>('.proof-sandbox').checked;
    await this.useToken(service, sandbox);
    await service.depositor.draft(version, details, sandbox);
  }

  show() {
    const { service, version } = this;
    if (!service || !version) return;
    const { busy, status, problem } = service.depositor.store.getState();
    const { timestamp, deposit, archive } = this.proof();
    this.$('.proof-title').textContent =
      `Proof and DOI for v${version.version}`;
    this.$('.proof-time').textContent = !timestamp
      ? 'A timestamp proves later that this exact text existed by now.'
      : proves(timestamp, version.sha256)
        ? `${timestamp.authority} signed that this text existed on ${utc(timestamp.at)}.`
        : 'The timestamp kept here is not for this text. Make a new one.';
    this.$('.proof-stamp').hidden =
      !!timestamp && proves(timestamp, version.sha256);
    this.$('.proof-evidence').hidden = !timestamp;

    let line = this.$('.proof-item');
    line.replaceChildren();
    const say = (text: string) => line.append(text);
    const link = (text: string, href: string) => {
      const a = document.createElement('a');
      a.textContent = text;
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      line.append(a);
    };
    if (archive) {
      say(`Found on ${isoDay(archive.at)}: `);
      link(archive.id, itemAddress(archive.id));
      say('. It holds this exact text.');
    } else
      say(
        'An independent public copy, alongside Zenodo or instead of it. It gets a lasting address but no DOI.'
      );
    line = this.$('.proof-deposit');
    line.replaceChildren();
    if (!deposit)
      say(
        'Zenodo keeps this version for good and gives it a DOI, so that others can cite it.'
      );
    else if (deposit.published) {
      say('Published: ');
      link(`doi.org/${deposit.doi}`, `https://doi.org/${deposit.doi}`);
      say(deposit.sandbox ? ' (a trial, so the DOI isn’t real).' : '.');
      if (deposit.conceptDoi)
        say(
          ` The paper as a whole, whatever the version: ${deposit.conceptDoi}.`
        );
    } else {
      say(`A draft, with the DOI ${deposit.doi} reserved. `);
      if (deposit.url) link('See it on Zenodo', deposit.url);
      if (deposit.files.length) say(`. In it: ${deposit.files.join(', ')}.`);
    }
    const published = !!deposit?.published;
    const draft = !!deposit && !published;
    for (const el of this.querySelectorAll<HTMLElement>(
      '.proof-details > *:not(.proof-keep)'
    ))
      el.toggleAttribute('data-off', published);
    this.$('.proof-draft').textContent = draft
      ? 'Update the draft'
      : 'Make a draft on Zenodo';
    this.$('.proof-finish').hidden = !draft;
    this.$('.proof-done').hidden = !published;

    for (const b of this.querySelectorAll('button')) b.disabled = !!busy;
    this.$<HTMLButtonElement>('.proof-close').disabled = false;
    const sure = this.$<HTMLInputElement>('.proof-sure').checked;
    this.$<HTMLButtonElement>('.proof-publish').disabled = !!busy || !sure;
    this.$('.proof-status').textContent = busy || status;
    this.$('.proof-problem').textContent = problem;
  }
}

if (!customElements.get(ProvenanceDialogComponent.tagName)) {
  customElements.define(
    ProvenanceDialogComponent.tagName,
    ProvenanceDialogComponent
  );
}
