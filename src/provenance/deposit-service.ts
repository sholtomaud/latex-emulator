/**
 * Timestamping and depositing from the browser (ADR 0060): the version's
 * files from the workspace, the tokens, and the network. Loaded when the
 * dialog is first opened.
 */
import { appVault } from '../storage/app-vault.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { submissionInput } from '../submission/submission-service.ts';
import { downloadBlob } from '../util/download.ts';
import { zip } from '../util/zip.ts';
import { workspaceActions } from '../workspace/workspace-service.ts';
import { Depositor } from './depositor.ts';
import type { DepositVersion } from './depositor.ts';
import { depositCsl, detailsFrom } from './details.ts';
import type { Details } from './details.ts';
import { provenanceRecords } from './provenance-service.ts';
import { evidence } from './timestamp.ts';
import type { EvidenceFile } from './timestamp.ts';
import { versionFiles } from './version-files.ts';

const tokenName = (sandbox: boolean) => (sandbox ? 'zenodo-sandbox' : 'zenodo');
/** Tokens typed this session; the vault holds them only if remembered. */
const typed = new Map<string, string>();

export async function token(sandbox: boolean): Promise<string> {
  const name = tokenName(sandbox);
  return typed.get(name) ?? (await appVault.get(name).catch(() => null)) ?? '';
}

export async function setToken(
  sandbox: boolean,
  value: string,
  remember: boolean
): Promise<void> {
  const name = tokenName(sandbox);
  if (value) typed.set(name, value);
  else typed.delete(name);
  if (remember && value) await appVault.put(name, value).catch(() => {});
  // Saving can make the browser ask, so only to forget what was there.
  else if (appVault.cached(name))
    await appVault.put(name, null).catch(() => {});
}

export const depositor = new Depositor({
  records: provenanceRecords,
  fetch: (url, init) => fetch(url, init),
  random: () => crypto.getRandomValues(new Uint8Array(8)),
  now: () => Date.now(),
  token,
  files: filesOf,
});

export function versionOf(versionId: string): DepositVersion | null {
  const { activeId, versions } = workspaceStore.getState();
  const v = versions.find((x) => x.id === versionId);
  return v && activeId ? { ...v, documentId: activeId } : null;
}

async function filesOf(v: DepositVersion): Promise<EvidenceFile[]> {
  const file = workspaceActions.versionFile(v.id);
  const input = await submissionInput();
  if (!file || !input) throw new Error('Open the document again first.');
  const record = await provenanceRecords.read(v.documentId);
  return versionFiles(
    file.fileName,
    { ...input, source: file.text },
    record.versions[v.id]?.timestamp,
    new Date(v.createdAt)
  );
}

/** What the author told a repository last, else what the version says. */
export function detailsOf(v: DepositVersion): Details {
  const file = workspaceActions.versionFile(v.id);
  const now = detailsFrom(file?.text ?? '', v.label);
  const before = provenanceRecords.store.getState().record?.details;
  if (!before) return now;
  // The text changes from version to version; what isn't in it stays.
  const known = new Map(before.creators.map((c) => [c.name, c]));
  return {
    ...before,
    title: now.title || before.title,
    abstract: now.abstract || before.abstract,
    keywords: now.keywords.length ? now.keywords : before.keywords,
    creators: now.creators.length
      ? now.creators.map((c) => ({
          ...c,
          orcid: c.orcid || (known.get(c.name)?.orcid ?? ''),
          affiliation: known.get(c.name)?.affiliation ?? '',
        }))
      : before.creators,
  };
}

export async function timestamp(versionId: string): Promise<void> {
  const v = versionOf(versionId);
  if (v && !(await depositor.timestamp(v)))
    workspaceStore.setState({
      versionStatus: `v${v.version} has no timestamp. ${depositor.store.getState().problem}`,
    });
}

const download = async (fileName: string, files: EvidenceFile[]) =>
  downloadBlob(
    fileName,
    new Blob([await zip(files, new Date())], { type: 'application/zip' })
  );

/** The version, its timestamp, and how to check it with openssl. */
export async function downloadEvidence(v: DepositVersion): Promise<void> {
  const file = workspaceActions.versionFile(v.id);
  const proof = (await provenanceRecords.read(v.documentId)).versions[v.id]
    ?.timestamp;
  if (file && proof)
    await download(
      file.fileName.replace(/\.tex$/, '-timestamp.zip'),
      evidence(file.fileName, file.text, v.sha256, proof)
    );
}

/** What would be sent, to upload by hand. */
export async function downloadFiles(v: DepositVersion): Promise<void> {
  const files = await filesOf(v);
  await download(files[0].path.replace(/\.tex$/, '-deposit.zip'), files);
}

/** Cite the deposit: its entry goes in the document's .bib file. */
export async function addToLibrary(v: DepositVersion): Promise<void> {
  const record = await provenanceRecords.read(v.documentId);
  const doi = record.versions[v.id]?.deposit?.doi;
  if (!doi) return;
  const key = await workspaceActions.addCsl(depositCsl(detailsOf(v), v, doi));
  depositor.store.setState({
    problem: '',
    status: key
      ? `Added to your references. Cite it with \\citep{${key}}.`
      : '',
  });
}
