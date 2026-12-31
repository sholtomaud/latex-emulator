/**
 * The extensions (#71, ADR 0069): those that ship with this copy of the app
 * and those the author added from a file, which are on, and running their
 * checkers, commands and tools. Storage, the frames and the document are
 * passed in, so this is tested in Node; extensions-service.ts wires it to
 * the browser.
 */
import { Store } from '../core/store.ts';
import type { TextEdit } from '../changes/changes.ts';
import type { ToolDef } from '../assistant/providers.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import type { StyleProfile } from '../latex/lint/style.ts';
import type { SubmissionPack } from '../submission/pack.ts';
import {
  asksForMore,
  compareVersions,
  incompatible,
  readManifest,
} from './manifest.ts';
import type { ExtensionManifest } from './manifest.ts';
import { readPackage } from './package.ts';
import { proseSpans } from './prose-spans.ts';
import type { ExtensionDocument, Kind, Registered } from './protocol.ts';
import { readAnswer, readFindings } from './results.ts';

/** What is kept for an extension; one that ships only has its switch. */
export interface StoredExtension {
  id: string;
  enabled: boolean;
  /** The manifest and main.js of one added from a file. */
  file?: { json: unknown; code: string };
}

export interface ExtensionStore {
  all(): Promise<StoredExtension[]>;
  put(extension: StoredExtension): Promise<void>;
  delete(id: string): Promise<void>;
}

export class MemoryExtensions implements ExtensionStore {
  private map = new Map<string, StoredExtension>();
  async all() {
    return [...this.map.values()];
  }
  async put(e: StoredExtension) {
    this.map.set(e.id, e);
  }
  async delete(id: string) {
    this.map.delete(id);
  }
}

/** Code that is running: in a frame, or the app's own. */
export interface Runner {
  ready: Promise<Registered>;
  run(kind: Kind, name: string, input: unknown, ms: number): Promise<unknown>;
  close(): void;
}

export interface Shipped {
  json: unknown;
  /** Its main.js, read when it first runs; '' when it has none. */
  code: () => Promise<string>;
  /** Part of the app itself: runs in the page, not in a frame. */
  builtin?: (problem: (message: string) => void) => Runner;
  /** Off until the author turns it on. */
  off?: true;
}

export interface Extension {
  manifest: ExtensionManifest;
  /** Ships with this copy of the app, or was added from a file. */
  shipped: boolean;
  enabled: boolean;
  /** Why it isn't running although it is on; '' when nothing is wrong. */
  problem: string;
}

/** An extension from a file, until the author agrees to add it. */
export interface PendingExtension {
  manifest: ExtensionManifest;
  json: unknown;
  code: string;
  /** The one it replaces. */
  replaces: ExtensionManifest | null;
  asksForMore: boolean;
}

export interface ExtensionsState {
  /** False until the author's choices have been read. */
  loaded: boolean;
  extensions: Extension[];
  pending: PendingExtension | null;
  status: string;
}

export interface ExtensionsDeps {
  store: ExtensionStore;
  shipped: Shipped[];
  /** Run code in a frame of its own. */
  start(
    manifest: ExtensionManifest,
    code: string,
    problem: (message: string) => void
  ): Runner;
  document(): ExtensionDocument | null;
  /**
   * Make a command's edits, given for `source`: suggested or made at once,
   * as it may. '' when done, else why not.
   */
  edit(
    manifest: ExtensionManifest,
    source: string,
    edits: TextEdit[]
  ): Promise<string>;
}

const CHECK_MS = 10_000;
const COMMAND_MS = 60_000;

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A tool's name for the model: at most 64 characters, as providers ask. */
const toolName = (m: ExtensionManifest, name: string) => `x_${m.id}_${name}`;

export class ExtensionsController {
  readonly store = new Store<ExtensionsState>({
    loaded: false,
    extensions: [],
    pending: null,
    status: '',
  });
  private deps: ExtensionsDeps;
  private code = new Map<string, () => Promise<string>>();
  private builtin = new Map<string, NonNullable<Shipped['builtin']>>();
  private runners = new Map<string, Promise<Runner>>();
  private loading: Promise<void> | null = null;

  constructor(deps: ExtensionsDeps) {
    this.deps = deps;
    // What ships is on until the author's choices are read, so its packs
    // are there from the start; but for one that has to be asked for.
    this.store.setState({
      extensions: deps.shipped.flatMap(({ json, code, builtin, off }) => {
        let manifest: ExtensionManifest;
        try {
          manifest = readManifest(json);
        } catch (e) {
          // Whoever made this build sees it; the app works without it.
          console.error('An extension in this build was left out.', e);
          return [];
        }
        this.code.set(manifest.id, code);
        if (builtin) this.builtin.set(manifest.id, builtin);
        return [
          {
            manifest,
            shipped: true,
            enabled: !off,
            problem: incompatible(manifest),
          },
        ];
      }),
    });
  }

  /** The author's choices and the extensions they added, read once. */
  load(): Promise<void> {
    return (this.loading ??= (async () => {
      const kept = await this.deps.store.all();
      const { extensions } = this.store.getState();
      const shipped = extensions.map((e) => ({
        ...e,
        enabled: kept.find((k) => k.id === e.manifest.id)?.enabled ?? e.enabled,
      }));
      const added = kept.flatMap(({ id, enabled, file }): Extension[] => {
        // One that ships now replaces a file of the same id.
        if (!file || shipped.some((s) => s.manifest.id === id)) return [];
        try {
          const manifest = readManifest(file.json);
          this.code.set(id, async () => file.code);
          return [
            {
              manifest,
              shipped: false,
              enabled,
              problem: incompatible(manifest),
            },
          ];
        } catch {
          return [];
        }
      });
      this.store.setState({
        loaded: true,
        extensions: sorted([...shipped, ...added]),
      });
    })());
  }

  find = (id: string): Extension | undefined =>
    this.store.getState().extensions.find((e) => e.manifest.id === id);

  /** Those that are on and can run. */
  active(): ExtensionManifest[] {
    return this.store
      .getState()
      .extensions.filter((e) => e.enabled && !e.problem)
      .map((e) => e.manifest);
  }

  /**
   * The packs to offer. One that ships keeps its id; one from a file is
   * named after its extension, so it can't stand in for another.
   */
  packs(): SubmissionPack[] {
    return this.active().flatMap((m) =>
      this.find(m.id)!.shipped
        ? m.packs
        : m.packs.map((p) => ({ ...p, id: `${m.id}/${p.id}` }))
    );
  }

  styles(): StyleProfile[] {
    return this.active().flatMap((m) => m.styles);
  }

  /** An extension's main.js, for a frame that shows one of its views. */
  source(id: string): Promise<string> {
    return this.code.get(id)?.() ?? Promise.resolve('');
  }

  /** Read a file, and ask the author whether to add what is in it. */
  async open(bytes: Uint8Array): Promise<void> {
    await this.load();
    this.store.setState({ pending: null, status: '' });
    try {
      const { json, manifest, code } = await readPackage(bytes);
      const problem = incompatible(manifest);
      if (problem) throw new Error(`${manifest.name}: ${problem}`);
      const known = this.find(manifest.id);
      if (known?.shipped)
        throw new Error(
          `${known.manifest.name} comes with the app under the id ${manifest.id}. An extension needs an id of its own.`
        );
      const replaces = known?.manifest ?? null;
      this.store.setState({
        pending: {
          manifest,
          json,
          code,
          replaces,
          asksForMore: replaces !== null && asksForMore(replaces, manifest),
        },
      });
    } catch (e) {
      this.store.setState({ status: said(e) });
    }
  }

  cancel(): void {
    this.store.setState({ pending: null });
  }

  /** The author agreed: add it, or replace the version there was. */
  async add(): Promise<void> {
    const { pending } = this.store.getState();
    if (!pending) return;
    const { manifest, json, code, replaces } = pending;
    const { id, name, version } = manifest;
    this.stop(id);
    await this.deps.store.put({ id, enabled: true, file: { json, code } });
    this.code.set(id, async () => code);
    this.store.setState({
      pending: null,
      extensions: sorted([
        ...this.store.getState().extensions.filter((e) => e.manifest.id !== id),
        { manifest, shipped: false, enabled: true, problem: '' },
      ]),
      status: !replaces
        ? `Added ${name} ${version}.`
        : `${compareVersions(replaces.version, version) > 0 ? 'Went back to' : 'Updated to'} ${name} ${version}.`,
    });
  }

  /** Turn one on or off. Turning it on starts a stopped one again. */
  async enable(id: string, enabled: boolean): Promise<void> {
    const e = this.find(id);
    if (!e) return;
    this.stop(id);
    this.change(id, { enabled, problem: incompatible(e.manifest) });
    const file = e.shipped
      ? undefined
      : (await this.deps.store.all()).find((k) => k.id === id)?.file;
    await this.deps.store.put({ id, enabled, ...(file ? { file } : {}) });
  }

  /** Forget one that came from a file. */
  async remove(id: string): Promise<void> {
    const e = this.find(id);
    if (!e || e.shipped) return;
    this.stop(id);
    this.code.delete(id);
    this.store.setState({
      extensions: this.store
        .getState()
        .extensions.filter((x) => x.manifest.id !== id),
      status: `Removed ${e.manifest.name}.`,
    });
    await this.deps.store.delete(id);
  }

  /** It can't go on, in the background or in a view. */
  failed(id: string, problem: string): void {
    this.stop(id);
    this.change(id, { problem });
  }

  /** Every checker's findings on a text. One that fails finds nothing. */
  async check(document: ExtensionDocument): Promise<Diagnostic[]> {
    const checking = this.active().filter((m) => m.checkers.length);
    if (!checking.length) return [];
    const input = { ...document, prose: proseSpans(document.source) };
    const found = await Promise.all(
      checking.flatMap((m) =>
        m.checkers.map(async (c) => {
          const value = await this.run(m, 'checker', c.id, input, CHECK_MS);
          return readFindings(
            value,
            { id: m.id, name: m.name, checker: c.id },
            document.source.length
          );
        })
      )
    );
    return found.flat();
  }

  /** Run a command; what to tell the author. */
  async command(id: string, command: string): Promise<string> {
    const m = this.active().find((x) => x.id === id);
    if (!m?.commands.some((c) => c.id === command))
      return 'This extension isn’t on.';
    const reads = m.permissions.document !== 'none';
    const document = reads ? this.deps.document() : null;
    try {
      const { message, edits } = readAnswer(
        await this.call(m, 'command', command, document, COMMAND_MS),
        document?.source.length ?? 0
      );
      if (!edits.length) return message || 'Done.';
      const why = await this.deps.edit(m, document?.source ?? '', edits);
      return why || message || 'Done.';
    } catch (e) {
      return said(e);
    }
  }

  /**
   * The tools the chat's model gets. One that can read the document has
   * none unless the assistant may read it too: its answers go to the model.
   */
  tools(mayRead: boolean): ToolDef[] {
    return this.active()
      .filter((m) => mayRead || m.permissions.document === 'none')
      .flatMap((m) =>
        m.tools.map((t) => ({
          name: toolName(m, t.name),
          description: `${m.name} (an extension): ${t.description}`,
          parameters: t.input as unknown as Record<string, unknown>,
        }))
      );
  }

  /** The extension and tool behind a name from tools(). */
  toolNamed(name: string, mayRead: boolean) {
    if (!this.tools(mayRead).some((t) => t.name === name)) return null;
    for (const m of this.active())
      for (const tool of m.tools)
        if (toolName(m, tool.name) === name) return { manifest: m, tool };
    return null;
  }

  /** Run a tool for the model. Rejects when it fails. */
  tool(manifest: ExtensionManifest, name: string, input: unknown) {
    return this.call(manifest, 'tool', name, input, COMMAND_MS);
  }

  private change(id: string, to: Partial<Extension>) {
    this.store.setState({
      extensions: this.store
        .getState()
        .extensions.map((e) => (e.manifest.id === id ? { ...e, ...to } : e)),
    });
  }

  private stop(id: string) {
    const running = this.runners.get(id);
    this.runners.delete(id);
    void running?.then(
      (r) => r.close(),
      () => {}
    );
  }

  private runner(m: ExtensionManifest): Promise<Runner> {
    let running = this.runners.get(m.id);
    if (!running) {
      const problem = (message: string) => {
        // Not from one that was stopped or replaced meanwhile.
        if (this.runners.get(m.id) === running) this.failed(m.id, message);
      };
      const builtin = this.builtin.get(m.id);
      running = builtin
        ? Promise.resolve(builtin(problem))
        : this.source(m.id).then((code) => this.deps.start(m, code, problem));
      this.runners.set(m.id, running);
    }
    return running;
  }

  private async call(
    m: ExtensionManifest,
    kind: Kind,
    name: string,
    input: unknown,
    ms: number
  ): Promise<unknown> {
    const runner = await this.runner(m);
    const registered = await runner.ready;
    if (!registered[kind].includes(name))
      throw new Error(`${m.name} has no ${kind} “${name}” in its code.`);
    return runner.run(kind, name, input, ms);
  }

  private async run(...args: Parameters<ExtensionsController['call']>) {
    try {
      return await this.call(...args);
    } catch {
      return null;
    }
  }
}

const sorted = (extensions: Extension[]) =>
  extensions.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
