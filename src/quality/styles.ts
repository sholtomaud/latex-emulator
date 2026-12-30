/**
 * Style profiles and the one the open document uses (#62, ADR 0071).
 * Storage is passed in, so this is tested in Node; style-service.ts wires
 * it to the browser.
 */
import { Store } from '../core/store.ts';
import {
  parseProfileFile,
  profileFile,
  readProfile,
  withSwitches,
} from '../latex/lint/style.ts';
import type { StyleProfile, Switches } from '../latex/lint/style.ts';

/** What is kept for a document. */
export interface DocumentStyle {
  /** A profile's name, or null. */
  profile: string | null;
  switches: Switches;
}

export interface StyleRepository {
  profiles(): Promise<unknown[]>;
  /** Replaces one of the same name. */
  putProfile(profile: StyleProfile): Promise<void>;
  deleteProfile(name: string): Promise<void>;
  document(id: string): Promise<DocumentStyle | undefined>;
  putDocument(id: string, style: DocumentStyle): Promise<void>;
  deleteDocument(id: string): Promise<void>;
}

export class MemoryStyles implements StyleRepository {
  private saved = new Map<string, StyleProfile>();
  private documents = new Map<string, DocumentStyle>();
  async profiles() {
    return [...this.saved.values()];
  }
  async putProfile(p: StyleProfile) {
    this.saved.set(p.name, p);
  }
  async deleteProfile(name: string) {
    this.saved.delete(name);
  }
  async document(id: string) {
    return this.documents.get(id);
  }
  async putDocument(id: string, style: DocumentStyle) {
    this.documents.set(id, style);
  }
  async deleteDocument(id: string) {
    this.documents.delete(id);
  }
}

export interface StylesState {
  documentId: string | null;
  /** By name. */
  profiles: StyleProfile[];
  /** The document's, or null. */
  profile: StyleProfile | null;
  switches: Switches;
  status: string;
}

export class Styles {
  readonly store = new Store<StylesState>({
    documentId: null,
    profiles: [],
    profile: null,
    switches: {},
    status: '',
  });
  private repository: StyleRepository;
  /** From extensions (ADR 0069); one the author saved wins over them. */
  private provided: StyleProfile[] = [];
  /** The name kept for the document, which may be of one not here now. */
  private wanted: string | null = null;

  constructor(repository: StyleRepository) {
    this.repository = repository;
  }

  /** The document's style, as the rules take it; null when it has none. */
  style(): StyleProfile | null {
    const { profile, switches } = this.store.getState();
    return profile || Object.keys(switches).length
      ? withSwitches(profile, switches)
      : null;
  }

  /** The extensions' profiles, which come and go as those are switched. */
  provide(provided: StyleProfile[]): void {
    const { profiles } = this.store.getState();
    const own = profiles.filter((p) => !this.provided.includes(p));
    this.provided = provided;
    const all = this.withProvided(own);
    this.store.setState({
      profiles: all,
      profile: all.find((p) => p.name === this.wanted) ?? null,
    });
  }

  private withProvided = (own: StyleProfile[]) =>
    sorted([
      ...own,
      ...this.provided.filter((p) => !own.some((o) => o.name === p.name)),
    ]);

  async openDocument(documentId: string): Promise<void> {
    this.wanted = null;
    this.store.setState({
      documentId,
      profile: null,
      switches: {},
      status: '',
    });
    const [saved, own] = await Promise.all([
      this.repository.profiles(),
      this.repository.document(documentId),
    ]);
    if (this.store.getState().documentId !== documentId) return;
    this.wanted = own?.profile ?? null;
    const profiles = this.withProvided(
      saved.flatMap((p) => {
        const profile = readProfile(p);
        return profile ? [profile] : [];
      })
    );
    this.store.setState({
      profiles,
      profile: profiles.find((p) => p.name === own?.profile) ?? null,
      switches: own?.switches ?? {},
    });
  }

  /** Use a profile for this document; null for none. */
  async choose(name: string | null): Promise<void> {
    this.wanted = name;
    const { profiles } = this.store.getState();
    this.store.setState({
      profile: profiles.find((p) => p.name === name) ?? null,
      status: '',
    });
    await this.saveDocument();
  }

  /** Switch a rule on or off, for this document. */
  async switch(code: string, on: boolean): Promise<void> {
    const { switches } = this.store.getState();
    this.store.setState({ switches: { ...switches, [code]: on } });
    await this.saveDocument();
  }

  /**
   * Keep a profile, replacing one of its name, and use it here. The switches
   * set for this document become part of it.
   */
  async save(profile: StyleProfile): Promise<void> {
    const read = readProfile(
      withSwitches(profile, this.store.getState().switches)
    );
    if (!read)
      return this.store.setState({ status: 'Give the style a name first.' });
    await this.keep(read, `Saved “${read.name}”.`, {});
  }

  /** A profile from a file, used for this document. */
  async import(contents: string): Promise<void> {
    const profile = parseProfileFile(contents);
    if (!profile)
      return this.store.setState({ status: 'This isn’t a style profile.' });
    const { profiles, switches } = this.store.getState();
    const known = profiles.some((p) => p.name === profile.name);
    await this.keep(
      profile,
      `${known ? 'Updated' : 'Added'} “${profile.name}”. This document uses it now.`,
      switches
    );
  }

  /** The document's profile as a file, or null. */
  export(): { name: string; contents: string } | null {
    const { profile } = this.store.getState();
    if (!profile) return null;
    const name = profile.name
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '');
    return {
      name: `${name || 'style'}.style.json`,
      contents: profileFile(profile),
    };
  }

  /** Forget the document's profile altogether. */
  async remove(): Promise<void> {
    const { profile, profiles } = this.store.getState();
    if (!profile) return;
    if (this.provided.includes(profile))
      return this.store.setState({
        status: `“${profile.name}” comes from an extension. Turn it off under Extensions.`,
      });
    await this.repository.deleteProfile(profile.name);
    this.wanted = null;
    this.store.setState({
      profiles: this.withProvided(
        profiles.filter(
          (p) => p.name !== profile.name && !this.provided.includes(p)
        )
      ),
      profile: null,
      status: `Deleted “${profile.name}”.`,
    });
    await this.saveDocument();
  }

  async forget(documentId: string): Promise<void> {
    await this.repository.deleteDocument(documentId);
  }

  private async keep(
    profile: StyleProfile,
    status: string,
    switches: Switches
  ) {
    await this.repository.putProfile(profile);
    this.wanted = profile.name;
    const { profiles } = this.store.getState();
    this.store.setState({
      profiles: sorted([
        ...profiles.filter((p) => p.name !== profile.name),
        profile,
      ]),
      profile,
      switches,
      status,
    });
    await this.saveDocument();
  }

  private async saveDocument() {
    const { documentId, profile, switches } = this.store.getState();
    if (documentId)
      await this.repository.putDocument(documentId, {
        // One whose extension is off now is still this document's.
        profile: profile?.name ?? this.wanted,
        switches,
      });
  }
}

const sorted = (profiles: StyleProfile[]) =>
  profiles.sort((a, b) => a.name.localeCompare(b.name));

/** One phrase on each line, “phrase => what to write instead”. */
export const bannedText = (banned: StyleProfile['banned']): string =>
  banned
    .map(({ phrase, instead }) =>
      instead ? `${phrase} => ${instead}` : phrase
    )
    .join('\n');

export const parseBanned = (text: string): StyleProfile['banned'] =>
  parseLines(text).map((line) => {
    const [phrase, ...rest] = line.split(/\s*(?:=>|→)\s*/);
    return { phrase, instead: rest.join(' ') };
  });

export const parseLines = (text: string): string[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

export const parseList = (text: string): string[] =>
  text
    .split(',')
    .map((l) => l.trim())
    .filter(Boolean);
