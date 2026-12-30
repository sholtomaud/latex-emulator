/**
 * An organisation's policy for its own copy of the app (#68, ADR 0065):
 * what the app may connect to, where documents are kept, and what the
 * organisation provides. What a policy leaves out is off. Pure.
 *
 * scripts/build-private.ts reads the administrator's file and writes it into
 * the page (html.ts); boot.ts applies it before anything else runs.
 */
import {
  AZURE_ORIGINS,
  PROVIDERS,
  PROVIDER_IDS,
} from '../assistant/providers.ts';
import type { ProviderId } from '../assistant/providers.ts';
import { readProfile } from '../latex/lint/style.ts';
import type { StyleProfile } from '../latex/lint/style.ts';

/**
 * What the app can look up or connect to, by the name a policy uses, with
 * every origin each needs (docs/outbound/). A test checks that no host in
 * index.html's CSP is missing here.
 */
export const SERVICES = {
  doi: {
    name: 'References by DOI, and retraction notices',
    origins: [
      'https://doi.org',
      'https://api.crossref.org',
      'https://data.crossref.org',
      'https://api.datacite.org',
      'https://data.datacite.org',
      'https://data.crosscite.org',
      'https://data.medra.org',
    ],
  },
  papers: {
    name: 'Finding papers, related work and originality',
    origins: [
      'https://api.openalex.org',
      'https://api.crossref.org',
      'https://api.semanticscholar.org',
      'https://api.datacite.org',
    ],
  },
  'free-copies': {
    name: 'Free copies of papers',
    origins: ['https://api.unpaywall.org', 'https://api.openalex.org'],
  },
  'zotero-web': {
    name: 'The zotero.org library',
    origins: ['https://api.zotero.org'],
  },
  timestamps: {
    name: 'Timestamps for versions',
    origins: ['https://timestamp.sigstore.dev'],
  },
  zenodo: {
    name: 'Deposits on Zenodo',
    origins: ['https://zenodo.org', 'https://sandbox.zenodo.org'],
  },
  'internet-archive': {
    name: 'Copies of cited pages in the Internet Archive',
    origins: ['https://archive.org'],
  },
  'zotero-app': {
    name: 'Zotero on this computer',
    origins: ['http://127.0.0.1:23119', 'http://localhost:23119'],
  },
  agents: {
    name: 'Agents on this computer',
    origins: ['http://127.0.0.1:23130'],
  },
} as const satisfies Record<
  string,
  { name: string; origins: readonly string[] }
>;

export type ServiceId = keyof typeof SERVICES;
export const SERVICE_IDS = Object.keys(SERVICES) as ServiceId[];

export interface Policy {
  organisation: string;
  /** Where this copy is served from, ending in /; '' for a site's root. */
  site: string;
  /** Whom to ask, shown as it is written. */
  contact: string;
  /** 'memory': RAM-only for everyone. */
  storage: 'browser' | 'memory';
  services: ServiceId[];
  assistant: {
    providers: ProviderId[];
    /** Addresses for the local provider; none: any port on this computer. */
    localServers: string[];
    /** Addresses for Azure OpenAI (or a gateway to it); none: any resource. */
    azureResources: string[];
  };
  /** Whether extensions run, the app's own included (ADR 0069). */
  extensions: boolean;
  library: { resolver: string; proxy: string };
  styles: StyleProfile[];
  /** The style of a document that hasn't been given one. */
  defaultStyle: string;
  /** Shown, not enforced. */
  licence: { holder: string; reference: string; expires: string } | null;
}

/** Nothing allowed: also what a page with an unreadable policy gets. */
export const LOCKED: Policy = {
  organisation: '',
  site: '',
  contact: '',
  storage: 'browser',
  services: [],
  assistant: { providers: [], localServers: [], azureResources: [] },
  extensions: false,
  library: { resolver: '', proxy: '' },
  styles: [],
  defaultStyle: '',
  licence: null,
};

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** An http(s) address without a name or password in it, tidied; or null. */
function address(v: string): string | null {
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return null;
  }
  return /^https?:$/.test(url.protocol) && !url.username && !url.password
    ? url.href
    : null;
}

/**
 * The policy in a file, or everything wrong with it. Strict: a misspelt
 * name would otherwise quietly switch something off.
 */
export function parsePolicy(
  json: unknown
): { ok: true; policy: Policy } | { ok: false; problems: string[] } {
  if (!isObject(json))
    return { ok: false, problems: ['The policy must be a JSON object.'] };
  const problems: string[] = [];
  const known = (o: Json, where: string, names: string[]) => {
    for (const name of Object.keys(o))
      if (!names.includes(name))
        problems.push(
          `${where}${name} isn’t a setting. Use ${names.join(', ')}.`
        );
  };
  const section = (name: string, names: string[]): Json => {
    const v = json[name];
    if (v === undefined || v === null) return {};
    if (!isObject(v)) {
      problems.push(`${name} must be an object.`);
      return {};
    }
    known(v, `${name}.`, names);
    return v;
  };
  const text = (o: Json, name: string, where = ''): string => {
    const v = o[name];
    if (v === undefined) return '';
    if (typeof v === 'string') return v.trim();
    problems.push(`${where}${name} must be text.`);
    return '';
  };
  const list = (o: Json, name: string, where = ''): unknown[] => {
    const v = o[name];
    if (v === undefined) return [];
    if (Array.isArray(v)) return v;
    problems.push(`${where}${name} must be a list.`);
    return [];
  };
  const oneOf = <T extends string>(
    items: unknown[],
    names: readonly T[],
    where: string
  ): T[] => {
    for (const item of items)
      if (!names.includes(item as T))
        problems.push(
          `${where}: “${String(item)}” isn’t one of ${names.join(', ')}.`
        );
    return names.filter((n) => items.includes(n));
  };
  const web = (o: Json, name: string, where: string): string => {
    const v = text(o, name, where);
    if (v && !address(v))
      problems.push(`${where}${name}: “${v}” isn’t a web address.`);
    return v;
  };

  known(json, '', Object.keys(LOCKED));
  const organisation = text(json, 'organisation');
  if (!organisation) problems.push('organisation: say whose policy this is.');
  const storage = json.storage ?? 'browser';
  if (storage !== 'browser' && storage !== 'memory')
    problems.push('storage must be “browser” or “memory”.');

  const extensions = json.extensions ?? false;
  if (typeof extensions !== 'boolean')
    problems.push('extensions must be true or false.');

  const assistant = section('assistant', [
    'providers',
    'localServers',
    'azureResources',
  ]);
  const providers = oneOf(
    list(assistant, 'providers', 'assistant.'),
    PROVIDER_IDS,
    'assistant.providers'
  );
  const servers = (name: string, provider: ProviderId, scheme: RegExp) => {
    const urls = list(assistant, name, 'assistant.').flatMap((v) => {
      const url = typeof v === 'string' ? address(v) : null;
      if (url && scheme.test(url)) return [url.replace(/\/+$/, '')];
      problems.push(
        `assistant.${name}: “${String(v)}” isn’t an ${scheme.test('http:') ? 'http:// or ' : ''}https:// address.`
      );
      return [];
    });
    if (urls.length && !providers.includes(provider))
      problems.push(
        `assistant.${name} has addresses: add “${provider}” to assistant.providers to use them.`
      );
    return urls;
  };
  const localServers = servers('localServers', 'local', /^https?:/);
  const azureResources = servers('azureResources', 'azure', /^https:/);

  const library = section('library', ['resolver', 'proxy']);
  const styles = list(json, 'styles').flatMap((v, i) => {
    const profile = readProfile(v);
    if (profile) return [profile];
    problems.push(`styles[${i}] isn’t a style profile with a name.`);
    return [];
  });
  const defaultStyle = text(json, 'defaultStyle');
  if (defaultStyle && !styles.some((s) => s.name === defaultStyle))
    problems.push(`defaultStyle: no style here is called “${defaultStyle}”.`);
  const licence = section('licence', ['holder', 'reference', 'expires']);

  const site = web(json, 'site', '');
  if (site && !/^https?:\/\/[^?#]+\/$/.test(site))
    problems.push('site must end in / and have no ? or #.');

  const policy: Policy = {
    organisation,
    site,
    contact: text(json, 'contact'),
    storage: storage === 'memory' ? 'memory' : 'browser',
    services: oneOf(list(json, 'services'), SERVICE_IDS, 'services'),
    assistant: { providers, localServers, azureResources },
    extensions: extensions === true,
    library: {
      resolver: web(library, 'resolver', 'library.'),
      proxy: web(library, 'proxy', 'library.'),
    },
    styles,
    defaultStyle,
    licence: json.licence
      ? {
          holder: text(licence, 'holder', 'licence.'),
          reference: text(licence, 'reference', 'licence.'),
          expires: text(licence, 'expires', 'licence.'),
        }
      : null,
  };
  return problems.length ? { ok: false, problems } : { ok: true, policy };
}

const THIS_COMPUTER = ['http://localhost:*', 'http://127.0.0.1:*'];

/** Every origin the app may send a request to, as the CSP writes them. */
export function allowedOrigins(p: Policy): string[] {
  const { providers, localServers, azureResources } = p.assistant;
  const origins = (urls: string[], any: readonly string[]) =>
    urls.length ? urls.map((u) => new URL(u).origin) : any;
  return [
    ...new Set([
      ...p.services.flatMap((id): readonly string[] => SERVICES[id].origins),
      ...providers.flatMap((id) =>
        id === 'local'
          ? origins(localServers, THIS_COMPUTER)
          : id === 'azure'
            ? origins(azureResources, AZURE_ORIGINS)
            : [new URL(PROVIDERS[id].baseUrl).origin]
      ),
    ]),
  ];
}

/** Whether a request may go to `url`. */
export function isAllowed(url: string, origins: readonly string[]): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return (
    origins.includes(u.origin) ||
    origins.includes(`${u.protocol}//${u.hostname}:*`) ||
    // As in a CSP, * is any number of labels, but at least one.
    origins.some((o) => {
      const [scheme, domain] = o.split('*.');
      return (
        !!domain &&
        scheme === `${u.protocol}//` &&
        u.host.endsWith(`.${domain}`)
      );
    })
  );
}

const isHere = (host: string) =>
  /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host);

export interface PrivacyStatement {
  /** What the app connects to; '' without a policy. */
  headline: string;
  /** The hosts off this computer. */
  hosts: string[];
  /** What RAM-only means here; '' when it is off. */
  ram: string;
}

/** What the privacy bar says. It is a promise, so it is worked out. */
export function privacyStatement(
  policy: Policy | null,
  ramOnly: boolean
): PrivacyStatement {
  const ram = ramOnly
    ? 'Kept in memory only: closing this tab loses your work unless you back it up'
    : '';
  if (!policy) return { headline: '', hosts: [], ram };
  const hosts = allowedOrigins(policy)
    .map((o) => new URL(o.replace(/:\*$/, '')))
    .filter((u) => !isHere(u.hostname))
    .map((u) => u.host);
  const but = policy.services.includes('agents')
    ? ', except through agents you connect'
    : '';
  const headline = !hosts.length
    ? `Nothing leaves this device${but}`
    : hosts.length <= 2
      ? `Connects only to ${hosts.join(' and ')}`
      : `Connects only to ${hosts.length} sites`;
  return { headline, hosts, ram };
}
