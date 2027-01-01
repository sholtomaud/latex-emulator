/**
 * The assistant's chat (ADR 0023): which provider and model, whether the
 * open document may be read, the conversation per document, and sending
 * with a streamed reply. Everything it touches outside itself (fetch,
 * storage, preferences, keys) is passed in, so it is tested in Node; the
 * browser wiring is `assistant-service.ts`.
 */
import { Store } from '../core/store.ts';
import { fetchModels, streamChat } from './chat-client.ts';
import { answerOpenCalls, runToolLoop, withHint } from './run-tools.ts';
import type { LoopTools } from './run-tools.ts';
import {
  parseAssistantSettings,
  systemPrompt,
  withExcerpt,
} from './context.ts';
import type { AssistantSettings, Excerpt } from './context.ts';
import { EDIT_OUTCOME } from './edits.ts';
import type { EditProposals, ProposedEdit } from './edits.ts';
import { splitFences } from './fences.ts';
import type { KeyStore } from './key-store.ts';
import {
  PROVIDERS,
  azureBaseUrl,
  baseUrlProblem,
  buildChatRequest,
  buildModelsRequest,
} from './providers.ts';
import type {
  AssistantLimits,
  ChatMessage,
  ProviderConfig,
  ProviderId,
} from './providers.ts';
import type { AiSource, Offered } from '../ai-use/provenance.ts';

/** Where conversations are kept, per document. */
export interface ChatStore {
  get(documentId: string): Promise<ChatMessage[] | undefined>;
  put(documentId: string, messages: ChatMessage[]): Promise<void>;
  delete(documentId: string): Promise<void>;
}

export class MemoryChats implements ChatStore {
  private chats = new Map<string, ChatMessage[]>();
  async get(id: string) {
    return this.chats.get(id);
  }
  async put(id: string, messages: ChatMessage[]) {
    this.chats.set(id, messages);
  }
  async delete(id: string) {
    this.chats.delete(id);
  }
}

type ReplyMessage = Extract<ChatMessage, { role: 'assistant' }>;
const isReply = (m: ChatMessage): m is ReplyMessage => m.role === 'assistant';

/** Who wrote a reply; null for one from before that was recorded. */
export const writer = (m: ReplyMessage | undefined): AiSource | null =>
  m?.provider ? { provider: m.provider, model: m.model ?? '' } : null;

export interface AssistantDeps {
  /** What the organisation's policy allows (ADR 0065); null: everything. */
  limits?: AssistantLimits | null;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  chats: ChatStore;
  keys: KeyStore;
  readPref: (key: string) => string | null;
  writePref: (key: string, value: string) => void;
  /** The tools the model may call (ADR 0025); none if left out. */
  tools?: LoopTools;
  /** The edits the open conversation proposes (ADR 0034). */
  edits?: Pick<EditProposals, 'open'>;
  /** What the author has told it about the open document (ADR 0099). */
  told?: () => string;
  /** Check the citations in LaTeX the model has suggested (ADR 0034). */
  checkCitations?: (latex: string) => void;
}

export interface AssistantState {
  settings: AssistantSettings;
  documentId: string | null;
  documentName: string;
  messages: ChatMessage[];
  /** A reply is arriving. */
  streaming: boolean;
  /** Why the last send failed ('' when it didn't). */
  error: string;
  /** A question that wasn't answered, to put back in the composer. */
  draft: string;
  /** The open document may be sent to the model. */
  mayRead: boolean;
  /** Selected lines to send with the next question. */
  attachment: Excerpt | null;
  /** "Review as I write" is on for the open document (ADR 0025 §3). */
  reviewing: boolean;
  /** "Suggest as I type" is on for the open document (ADR 0036). */
  suggesting: boolean;
  /** "Check in on progress" is on for the open document (ADR 0096). */
  checkingIn: boolean;
}

const SETTINGS = 'assistant-settings';
export const ASSISTANT_OFF = 'Your organisation has turned the assistant off.';
const needsKey = (p: ProviderId) =>
  `${PROVIDERS[p].name} needs an API key. Add one in Assistant setup.`;

export class AssistantController {
  readonly store: Store<AssistantState>;
  private deps: AssistantDeps;
  private abort: AbortController | null = null;

  constructor(deps: AssistantDeps) {
    this.deps = deps;
    this.store = new Store<AssistantState>({
      settings: parseAssistantSettings(deps.readPref(SETTINGS), deps.limits),
      documentId: null,
      documentName: '',
      messages: [],
      streaming: false,
      error: '',
      draft: '',
      mayRead: false,
      attachment: null,
      reviewing: false,
      suggesting: false,
      checkingIn: false,
    });
    // A key added after "needs an API key" clears the message.
    deps.keys.addEventListener('change', () => {
      const { error, settings } = this.store.getState();
      if (error === needsKey(settings.provider))
        this.store.setState({ error: '' });
    });
  }

  /** The request settings for a provider, with its key for this session. */
  config(provider: ProviderId): ProviderConfig {
    const { settings } = this.store.getState();
    return {
      provider,
      baseUrl:
        provider === 'local'
          ? settings.localBaseUrl
          : provider === 'azure'
            ? settings.azureBaseUrl
            : PROVIDERS[provider].baseUrl,
      model: settings.models[provider] || PROVIDERS[provider].defaultModel,
      apiKey: this.deps.keys.get(provider) || undefined,
    };
  }

  /** Why a provider can't be asked now, or null. */
  providerProblem(provider: ProviderId): string | null {
    const { limits } = this.deps;
    if (limits && !limits.providers.includes(provider))
      return limits.providers.length
        ? `Your organisation doesn’t allow ${PROVIDERS[provider].name}.`
        : ASSISTANT_OFF;
    if (PROVIDERS[provider].needsKey && !this.deps.keys.get(provider))
      return needsKey(provider);
    if (provider !== 'azure') return null;
    const { baseUrl, model } = this.config(provider);
    return baseUrl && model
      ? null
      : `Azure OpenAI needs ${baseUrl ? 'the name of a deployment, as its model' : 'your resource’s address'}. Add it in Assistant setup.`;
  }

  private saveSettings(settings: AssistantSettings) {
    this.deps.writePref(SETTINGS, JSON.stringify(settings));
    const { documentId } = this.store.getState();
    this.store.setState({
      settings,
      ...this.permissions(documentId, settings),
    });
  }

  /** What the assistant may do with a document. */
  private permissions(
    documentId: string | null,
    settings = this.store.getState().settings
  ) {
    const mayRead = !!documentId && settings.readDocuments.includes(documentId);
    return {
      mayRead,
      reviewing: mayRead && settings.reviewDocuments.includes(documentId!),
      suggesting: mayRead && settings.suggestDocuments.includes(documentId!),
      checkingIn: mayRead && settings.checkInDocuments.includes(documentId!),
    };
  }

  setProvider(provider: ProviderId) {
    this.saveSettings({ ...this.store.getState().settings, provider });
    this.store.setState({ error: '' });
  }

  setModel(provider: ProviderId, model: string) {
    const { settings } = this.store.getState();
    this.saveSettings({
      ...settings,
      models: { ...settings.models, [provider]: model.trim() },
    });
  }

  /** Why the address can't be used, or null once it is saved. */
  setLocalBaseUrl(url: string): string | null {
    const problem = baseUrlProblem(
      'local',
      url.trim(),
      this.deps.limits?.localServers
    );
    if (!problem)
      this.saveSettings({
        ...this.store.getState().settings,
        localBaseUrl: url.trim(),
      });
    return problem;
  }

  /** Why the resource's address can't be used, or null once it is saved. */
  setAzureBaseUrl(url: string): string | null {
    const address = azureBaseUrl(url);
    const problem = baseUrlProblem(
      'azure',
      address,
      this.deps.limits?.azureResources
    );
    if (!problem)
      this.saveSettings({
        ...this.store.getState().settings,
        azureBaseUrl: address,
      });
    return problem;
  }

  /** Let the model read the open document, or stop it. */
  allowReading(allow: boolean) {
    const { settings, documentId } = this.store.getState();
    if (!documentId) return;
    const others = settings.readDocuments.filter((d) => d !== documentId);
    this.saveSettings({
      ...settings,
      readDocuments: allow ? [...others, documentId] : others,
      // Reviewing and suggesting read the document: they stop with it.
      reviewDocuments: allow
        ? settings.reviewDocuments
        : settings.reviewDocuments.filter((d) => d !== documentId),
      suggestDocuments: allow
        ? settings.suggestDocuments
        : settings.suggestDocuments.filter((d) => d !== documentId),
      checkInDocuments: allow
        ? settings.checkInDocuments
        : settings.checkInDocuments.filter((d) => d !== documentId),
    });
  }

  /** Why the reviewer can't run now (ADR 0025 §3), or null. */
  reviewProblem(): string | null {
    const { settings, mayRead } = this.store.getState();
    const provider = settings.provider;
    if (!mayRead)
      return 'Let the assistant read this document first: the reviewer reads it.';
    const problem = this.providerProblem(provider);
    if (problem) return problem;
    if (!this.toolsEnabled(provider))
      return `The reviewer needs tools: turn them on for ${PROVIDERS[provider].name} in Assistant setup.`;
    return null;
  }

  /** Why the assistant can't work in a comment now (ADR 0083), or null. */
  commentProblem(): string | null {
    const { settings, mayRead } = this.store.getState();
    const { provider } = settings;
    if (!mayRead)
      return 'Let the assistant read this document first, in the assistant’s settings.';
    const problem = this.providerProblem(provider);
    if (problem) return problem;
    return this.toolsEnabled(provider)
      ? null
      : `The assistant needs tools to work in comments: turn them on for ${PROVIDERS[provider].name} in Assistant setup.`;
  }

  /** Review the open document as the author writes, or stop. */
  setReviewing(on: boolean) {
    const { settings, documentId, mayRead } = this.store.getState();
    if (!documentId || (on && !mayRead)) return;
    const others = settings.reviewDocuments.filter((d) => d !== documentId);
    this.saveSettings({
      ...settings,
      reviewDocuments: on ? [...others, documentId] : others,
    });
  }

  /** Suggest the next words in the open document as the author types. */
  setSuggesting(on: boolean) {
    const { settings, documentId, mayRead } = this.store.getState();
    if (!documentId || (on && !mayRead)) return;
    const others = settings.suggestDocuments.filter((d) => d !== documentId);
    this.saveSettings({
      ...settings,
      suggestDocuments: on ? [...others, documentId] : others,
    });
  }

  /** Look at how the open document is tracking, now and then (ADR 0096). */
  setCheckingIn(on: boolean) {
    const { settings, documentId, mayRead } = this.store.getState();
    if (!documentId || (on && !mayRead)) return;
    const others = settings.checkInDocuments.filter((d) => d !== documentId);
    this.saveSettings({
      ...settings,
      checkInDocuments: on ? [...others, documentId] : others,
    });
  }

  setSuggestModel(provider: ProviderId, model: string) {
    const { settings } = this.store.getState();
    this.saveSettings({
      ...settings,
      suggestModels: { ...settings.suggestModels, [provider]: model.trim() },
    });
  }

  /** The chat's provider, with the model for suggestions. */
  suggestConfig(): ProviderConfig {
    const { settings } = this.store.getState();
    const cfg = this.config(settings.provider);
    return {
      ...cfg,
      model:
        settings.suggestModels[cfg.provider] ||
        PROVIDERS[cfg.provider].suggestModel ||
        cfg.model,
    };
  }

  /** Why suggestions and check-ins can't be made now, or null. */
  suggestProblem(): string | null {
    const { settings, mayRead } = this.store.getState();
    if (!mayRead) return 'Let the assistant read this document first.';
    return this.providerProblem(settings.provider);
  }

  /** Switch to a document's own conversation. */
  async openDocument(documentId: string, name: string) {
    this.stop();
    this.store.setState({
      documentId,
      documentName: name,
      messages: [],
      error: '',
      draft: '',
      attachment: null,
    });
    this.store.setState(this.permissions(documentId));
    this.deps.edits?.open([]);
    const messages = (await this.deps.chats.get(documentId)) ?? [];
    if (this.store.getState().documentId !== documentId) return;
    this.deps.edits?.open(
      messages.flatMap((m) => (m.role === 'tool' && m.edit ? [m.edit] : []))
    );
    this.store.setState({ messages });
  }

  /** The model that proposed an edit of this conversation (ADR 0040). */
  sourceOf(edit: ProposedEdit): AiSource | null {
    const { messages } = this.store.getState();
    const at = messages.findIndex((m) => m.role === 'tool' && m.edit === edit);
    return writer(messages.slice(0, Math.max(at, 0)).findLast(isReply));
  }

  /** What the models have written in this conversation, newest first. */
  offered(): Offered[] {
    const { messages } = this.store.getState();
    return messages
      .flatMap((m): Offered[] =>
        m.role === 'assistant'
          ? [{ text: m.content, by: writer(m) }]
          : m.role === 'tool' && m.edit
            ? [{ text: m.edit.text, by: this.sourceOf(m.edit) }]
            : []
      )
      .reverse();
  }

  /**
   * An edit was applied, dismissed or lost its text: show it, keep it, and
   * let the model know with the next question. The message is changed in
   * place, because a reply still arriving has its own list of messages.
   */
  editSettled(edit: ProposedEdit) {
    const { messages, documentId, streaming } = this.store.getState();
    const of = messages.find((m) => m.role === 'tool' && m.edit === edit);
    if (!of) return;
    of.content = EDIT_OUTCOME[edit.status];
    this.store.setState({ messages: [...messages] });
    // A reply arriving is saved, with this, when it ends.
    if (documentId && !streaming)
      void this.deps.chats.put(documentId, messages);
  }

  /**
   * Ask the next question about these lines (null: don't). With `focus`,
   * the pane is asked to put the caret in the composer.
   */
  attach(excerpt: Excerpt | null, { focus = false } = {}) {
    this.store.setState({
      attachment: excerpt && excerpt.text.trim() ? excerpt : null,
    });
    if (focus) this.store.dispatchEvent(new Event('focus-composer'));
  }

  /** Rename the open document (its chat stays). */
  renameDocument(name: string) {
    this.store.setState({ documentName: name });
  }

  async clear() {
    this.stop();
    const { documentId } = this.store.getState();
    this.store.setState({ messages: [], error: '', draft: '' });
    this.deps.edits?.open([]);
    if (documentId) await this.deps.chats.delete(documentId);
  }

  stop() {
    this.abort?.abort();
  }

  /** Tools on for this provider (ADR 0025)? On unless turned off. */
  toolsEnabled(provider: ProviderId): boolean {
    return (
      !!this.deps.tools &&
      !this.store.getState().settings.toolsOff.includes(provider)
    );
  }

  setToolsEnabled(provider: ProviderId, on: boolean) {
    const { settings } = this.store.getState();
    const rest = settings.toolsOff.filter((p) => p !== provider);
    this.saveSettings({
      ...settings,
      toolsOff: on ? rest : [...rest, provider],
    });
  }

  /**
   * Ask a question. The reply streams into the conversation; if the model
   * calls tools, each runs, its result goes back, and the answer goes on.
   */
  async send(text: string, source: string) {
    const question = text.trim();
    const state = this.store.getState();
    if (!question || state.streaming) return;
    const provider = state.settings.provider;
    const cfg = this.config(provider);
    const problem = this.providerProblem(provider);
    if (problem) {
      this.store.setState({ error: problem, draft: question });
      return;
    }
    const content = state.attachment
      ? withExcerpt(question, state.attachment)
      : question;
    const tools = this.toolsEnabled(provider) ? this.deps.tools! : null;
    const system = systemPrompt(
      state.mayRead ? { name: state.documentName, source } : null,
      !!tools,
      state.mayRead ? this.deps.told?.() : ''
    );
    const abort = new AbortController();
    this.abort = abort;
    const start: ChatMessage[] = [...state.messages, { role: 'user', content }];
    this.store.setState({
      messages: start,
      streaming: true,
      error: '',
      draft: '',
      attachment: null,
    });
    // Who wrote each reply (ADR 0040): the model named in it, else the one
    // asked. Set in place: the loop goes on with the same messages.
    const by = { provider, model: cfg.model };
    const signed = (h: ChatMessage[]) => {
      for (const m of h.slice(start.length))
        if (isReply(m) && !m.provider)
          Object.assign(m, { provider, model: m.model || cfg.model });
      return h;
    };
    const result = await runToolLoop({
      cfg,
      system,
      history: start,
      tools,
      fetch: this.deps.fetch,
      signal: abort.signal,
      onUpdate: (h, live) =>
        this.store.setState({
          messages: live
            ? [...signed(h), { role: 'assistant', content: live, ...by }]
            : signed(h),
        }),
    });
    const { toolsRan, error, stopped } = result;
    let history = signed(result.history);
    const show = () => this.store.setState({ messages: history });
    this.abort = null;
    if (error && !toolsRan) {
      // Nothing was done: keep the question for a retry.
      this.store.setState({
        messages: state.messages,
        streaming: false,
        error: withHint(error),
        draft: question,
        attachment: state.attachment,
      });
      return;
    }
    history = answerOpenCalls(
      history,
      stopped ? 'Stopped before running.' : 'Not run.'
    );
    if (stopped) {
      const last = history.at(-1)!;
      if (last.role === 'assistant' && !last.toolCalls?.length)
        history[history.length - 1] = {
          ...last,
          content: last.content
            ? `${last.content}\n\n[Stopped.]`
            : '[Stopped.]',
        };
      else history.push({ role: 'assistant', content: '[Stopped.]' });
    }
    show();
    this.store.setState({ streaming: false, error: withHint(error) });
    for (const m of history.slice(start.length))
      if (m.role === 'assistant')
        for (const part of splitFences(m.content))
          if (part.kind === 'code') this.deps.checkCitations?.(part.text);
    if (
      this.store.getState().documentId === state.documentId &&
      state.documentId
    )
      await this.deps.chats.put(
        state.documentId,
        this.store.getState().messages
      );
  }

  /** The models a provider offers (throws with a readable message). */
  loadModels(provider: ProviderId): Promise<string[]> {
    return fetchModels(provider, buildModelsRequest(this.config(provider)), {
      fetch: this.deps.fetch,
    });
  }

  /** A short request to check the address, key and model work together. */
  async testConnection(provider: ProviderId): Promise<string> {
    const cfg = this.config(provider);
    const problem = this.providerProblem(provider);
    if (problem) return problem;
    let reply = '';
    try {
      for await (const piece of streamChat(
        provider,
        buildChatRequest(cfg, 'Reply with one word.', [
          { role: 'user', content: 'Say hello.' },
        ]),
        { fetch: this.deps.fetch }
      )) {
        reply += piece;
        if (reply.length > 80) break;
      }
    } catch (e) {
      return `Failed: ${e instanceof Error ? e.message : String(e)}`;
    }
    return `Connected: the model replied “${reply.trim().slice(0, 80)}”.`;
  }
}
