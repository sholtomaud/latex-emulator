/**
 * What a host page and a workbench in its iframe say to each other (#77,
 * ADR 0056); docs/embedding.md documents it for hosts that don't use
 * connectFrame. Between the windows only a greeting passes. Everything else
 * goes over the port the host sends with `connect`, which only the frame
 * the host named can have. Pure.
 */
import type { FailureCode } from '../commands/command.ts';
import type { LatexApp, LatexFrameProperties } from './api.ts';

export type Greeting =
  /** Host → frame: are you there? */
  | { latexEmulator: 'hello' }
  /** Frame → host, on loading and to `hello`; `instance` is new on each load. */
  | { latexEmulator: 'frame'; version: string; instance: string }
  /** Frame → host: your origin isn't in `hosts`. */
  | { latexEmulator: 'refused' }
  /** Host → frame, with a MessagePort. */
  | { latexEmulator: 'connect' };

/** Host → frame, on the port. */
export interface Call {
  id: number;
  method: string;
  args?: unknown[];
}

/** Frame → host, on the port; `ready` is the first. */
export type Reply =
  | { ready: true; version: string }
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; code: FailureCode; message: string }
  | { event: string; detail: unknown };

export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

export const greeting = (v: unknown): Greeting['latexEmulator'] | null =>
  isObject(v) && typeof v.latexEmulator === 'string'
    ? (v.latexEmulator as Greeting['latexEmulator'])
    : null;

/**
 * The commands' methods (embed-commands.ts; a test keeps them the same), as
 * a list so that the client module needs none of the commands.
 */
export const COMMANDS = [
  'getOutline',
  'getNode',
  'check',
  'proposeEdit',
  'applyEdit',
  'addReference',
] as const;

export const METHODS = [
  ...COMMANDS,
  'getSource',
  'setSource',
  'whenLoaded',
  'insert',
  'insertFigure',
  'print',
  'projectFiles',
  'getDiagnostics',
  'getSuggestions',
  'acceptSuggestion',
  'rejectSuggestion',
] as const;

export const EVENTS = [
  'latex-change',
  'latex-rendered',
  'latex-zoom',
  'latex-figure-open',
  'latex-diagnostics',
  'latex-suggestions',
  'latex-reference',
] as const;

export const PROPERTIES: readonly (keyof LatexFrameProperties)[] = [
  'value',
  'readOnly',
  'figures',
  'bibFiles',
  'images',
  'zoom',
];

/** What of an element, or of the app, passes: nothing else can be called. */
export interface Surface {
  methods: readonly string[];
  events: readonly string[];
  /** What `set` may set. */
  properties: readonly string[];
}

export const WORKBENCH: Surface = {
  methods: METHODS,
  events: EVENTS,
  properties: PROPERTIES,
};

/** The whole app, with the host keeping its document (ADR 0101). */
const APP_METHODS: readonly Exclude<
  keyof LatexApp,
  keyof EventTarget | 'close'
>[] = [
  'open',
  'getSource',
  'setSource',
  'setFigures',
  'setTheme',
  'insert',
  'flush',
];

export const APP: Surface = {
  methods: APP_METHODS,
  events: ['latex-change', 'latex-paper', 'latex-figure-open'],
  properties: [],
};
