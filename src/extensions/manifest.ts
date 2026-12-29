/**
 * An extension's manifest (#71, ADR 0069): what it is, what it adds and what
 * it asks for. It comes from someone else, so it is checked and bounded
 * here, and a problem is said in words for whoever is writing one. Pure.
 */
import type { Schema } from '../../zotero-plugin/src/validate.ts';
import { ACCESS } from '../commands/command.ts';
import type { Access, ObjectSchema } from '../commands/command.ts';
import { readProfile } from '../latex/lint/style.ts';
import type { StyleProfile } from '../latex/lint/style.ts';
import type { SubmissionPack } from '../submission/pack.ts';
import { ManifestError, items, line, record } from './manifest-values.ts';
import { readPack } from './pack-data.ts';

/**
 * The version of what an extension can use. Removing or changing something
 * raises the major number, an addition the minor one. A manifest names the
 * one it was written for.
 */
export const EXTENSION_API = '1.0';

export interface Permissions {
  /** The open document. */
  document: Access;
  /** The Zotero library, through the plugin. */
  library: Access;
}

export interface Contribution {
  id: string;
  title: string;
  about: string;
}
export interface ExtensionCommand extends Contribution {
  /** Also a button beside the app's checks, in the Comments view. */
  panel: 'checks' | '';
}
export interface ExtensionView extends Contribution {
  /** SVG path data on a 24 by 24 grid; '' shows the title's first letter. */
  icon: string;
  /** The custom element that is the view. */
  element: string;
}
export interface ExtensionTool {
  name: string;
  /** For the model. */
  description: string;
  input: ObjectSchema;
}

export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  /** The EXTENSION_API it was written for. */
  api: string;
  publisher: string;
  description: string;
  permissions: Permissions;
  checkers: Contribution[];
  commands: ExtensionCommand[];
  views: ExtensionView[];
  tools: ExtensionTool[];
  packs: SubmissionPack[];
  styles: StyleProfile[];
}

const ID = /^[a-z][a-z0-9-]{0,29}$/;
const TOOL = /^[a-z][a-z0-9_]{0,29}$/;
const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
/** What the HTML standard asks of a custom element's name, in ASCII. */
const ELEMENT = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
const PATH = /^[MmZzLlHhVvCcSsQqTtAa\d\s.,+-]*$/;

function matching(value: unknown, what: string, form: RegExp, as: string) {
  const text = line(value, what, 60);
  if (!form.test(text))
    throw new ManifestError(`${what} must be ${as}, not “${text}”.`);
  return text;
}

const id = (value: unknown, what: string) =>
  matching(value, what, ID, 'lower-case letters, digits and hyphens');

function contribution(value: unknown, what: string): Contribution {
  const o = record(value, what);
  return {
    id: id(o.id, `${what}.id`),
    title: line(o.title, `${what}.title`, 60),
    about: line(o.about ?? '', `${what}.about`, 300, true),
  };
}

function access(value: unknown, what: string): Access {
  if (value === undefined) return 'none';
  const found = ACCESS.find((a) => a === value);
  if (!found)
    throw new ManifestError(`${what} must be one of ${ACCESS.join(', ')}.`);
  return found;
}

/** A tool's schema: only what validate() checks, and no patterns to run. */
function schema(value: unknown, what: string, depth = 0): Schema {
  const o = record(value, what);
  const about = o.description
    ? { description: line(o.description, `${what}.description`, 1000) }
    : {};
  if (depth > 5) throw new ManifestError(`${what} is nested too deeply.`);
  const count = (key: string) =>
    typeof o[key] === 'number' && Number.isFinite(o[key])
      ? { [key]: o[key] }
      : {};
  switch (o.type) {
    case 'string':
      return {
        type: 'string',
        ...count('minLength'),
        ...count('maxLength'),
        ...(o.enum === undefined
          ? {}
          : {
              enum: items(o.enum, `${what}.enum`, 100).map((v, i) =>
                line(v, `${what}.enum[${i}]`, 200)
              ),
            }),
        ...about,
      };
    case 'integer':
      return {
        type: 'integer',
        ...count('minimum'),
        ...count('maximum'),
        ...about,
      };
    case 'boolean':
      return { type: 'boolean', ...about };
    case 'array':
      return {
        type: 'array',
        items: schema(o.items, `${what}.items`, depth + 1),
        ...about,
      };
    case 'object': {
      const properties = Object.entries(
        record(o.properties ?? {}, `${what}.properties`)
      ).slice(0, 50);
      const names = new Set(properties.map(([name]) => name));
      return {
        type: 'object',
        properties: Object.fromEntries(
          properties.map(([name, p]) => [
            matching(
              name,
              `${what}: an argument’s name`,
              /^[a-zA-Z][\w-]*$/,
              'letters, digits, hyphens and underscores'
            ),
            schema(p, `${what}.${name}`, depth + 1),
          ])
        ),
        required: items(o.required, `${what}.required`, 50)
          .map((r) => line(r, `${what}.required`, 60))
          .filter((r) => names.has(r)),
        additionalProperties: false,
        ...about,
      };
    }
    default:
      throw new ManifestError(
        `${what}.type must be string, integer, boolean, array or object.`
      );
  }
}

const list = <T>(
  value: unknown,
  what: string,
  read: (v: unknown, what: string) => T
): T[] => items(value, what, 50).map((v, i) => read(v, `${what}[${i}]`));

function unique(names: string[], what: string) {
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) throw new ManifestError(`${what} has “${twice}” twice.`);
}

/** The manifest, or a ManifestError saying what is wrong with it. */
export function readManifest(json: unknown): ExtensionManifest {
  const o = record(json, 'The manifest');
  const asked = record(o.permissions ?? {}, 'permissions');
  const m: ExtensionManifest = {
    id: id(o.id, 'id'),
    name: line(o.name, 'name', 60),
    version: matching(o.version, 'version', VERSION, 'like 1.0.0'),
    api: matching(o.api, 'api', /^\d{1,4}\.\d{1,4}$/, 'like 1.0'),
    publisher: line(o.publisher, 'publisher', 100),
    description: line(o.description, 'description', 500),
    permissions: {
      document: access(asked.document, 'permissions.document'),
      library: access(asked.library, 'permissions.library'),
    },
    checkers: list(o.checkers, 'checkers', contribution),
    commands: list(o.commands, 'commands', (v, what) => ({
      ...contribution(v, what),
      panel: record(v, what).panel === 'checks' ? 'checks' : '',
    })),
    views: list(o.views, 'views', (v, what) => {
      const view = record(v, what);
      const icon = line(view.icon ?? '', `${what}.icon`, 2000, true);
      if (!PATH.test(icon))
        throw new ManifestError(`${what}.icon must be SVG path data.`);
      return {
        ...contribution(v, what),
        icon,
        element: matching(
          view.element,
          `${what}.element`,
          ELEMENT,
          'a custom element’s name, with a hyphen'
        ),
      };
    }),
    tools: list(o.tools, 'tools', (v, what) => {
      const tool = record(v, what);
      const input = schema(
        tool.input ?? { type: 'object' },
        `${what}.input`
      ) as ObjectSchema;
      if (input.type !== 'object')
        throw new ManifestError(`${what}.input.type must be object.`);
      return {
        name: matching(
          tool.name,
          `${what}.name`,
          TOOL,
          'lower-case letters, digits and underscores'
        ),
        description: line(tool.description, `${what}.description`, 1000),
        input,
      };
    }),
    packs: list(o.packs, 'packs', readPack),
    styles: list(o.styles, 'styles', (v, what) => {
      const profile = readProfile(v);
      if (!profile) throw new ManifestError(`${what} needs a name.`);
      return profile;
    }),
  };
  unique(
    m.checkers.map((c) => c.id),
    'checkers'
  );
  unique(
    m.commands.map((c) => c.id),
    'commands'
  );
  unique(
    m.views.map((v) => v.id),
    'views'
  );
  unique(
    m.tools.map((t) => t.name),
    'tools'
  );
  unique(
    m.packs.map((p) => p.id),
    'packs'
  );
  if (m.checkers.length && m.permissions.document === 'none')
    throw new ManifestError(
      'A checker reads the document: set permissions.document to read.'
    );
  return m;
}

/** It has parts that are code, in main.js. */
export const needsCode = (m: ExtensionManifest): boolean =>
  m.checkers.length + m.commands.length + m.views.length + m.tools.length > 0;

/** Why this version of the app can't run it; '' when it can. */
export function incompatible(
  m: Pick<ExtensionManifest, 'api'>,
  api = EXTENSION_API
): string {
  const [major, minor] = m.api.split('.').map(Number);
  const [ours, additions] = api.split('.').map(Number);
  if (major < ours)
    return 'It was made for an older version of this app. Ask its publisher for a new one.';
  if (major > ours || minor > additions)
    return 'It needs a newer version of this app.';
  return '';
}

/** Below 0 when `a` is the older version. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

const DOCUMENT: Record<Access, string> = {
  none: '',
  read: 'Read the open document.',
  propose:
    'Read the open document, and suggest changes to it that wait for you.',
  edit: 'Read the open document, and change it without asking. Undo works.',
};
const LIBRARY: Record<Access, string> = {
  none: '',
  read: 'Read your Zotero library, if it is connected.',
  propose:
    'Read your Zotero library, if it is connected, and suggest corrections.',
  edit: 'Read your Zotero library, if it is connected, and add to it.',
};

/** What it may do, in words, for the author to agree to. */
export function permissionWords(m: ExtensionManifest): string[] {
  const words = [
    DOCUMENT[m.permissions.document],
    LIBRARY[m.permissions.library],
    m.tools.length
      ? 'Give the assistant’s model tools. What they answer goes to the model you chose.'
      : '',
  ].filter(Boolean);
  return words.length ? words : ['Nothing in your documents or library.'];
}

const MORE: Record<Access, number> = { none: 0, read: 1, propose: 2, edit: 3 };

/** The new version asks for something the old one didn't. */
export const asksForMore = (
  before: ExtensionManifest,
  after: ExtensionManifest
): boolean =>
  MORE[after.permissions.document] > MORE[before.permissions.document] ||
  MORE[after.permissions.library] > MORE[before.permissions.library] ||
  (after.tools.length > 0 && !before.tools.length);
