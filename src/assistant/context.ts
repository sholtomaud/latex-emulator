/**
 * What the assistant tells the model, and its remembered settings. Pure.
 *
 * The document is sent only for documents the user has allowed (per
 * document, ADR 0023 §3). The fixed instructions come first and never
 * change, so prompt caches (llama.cpp's, Anthropic's) can reuse them.
 */
import {
  PROVIDER_IDS,
  PROVIDERS,
  azureBaseUrl,
  baseUrlProblem,
} from './providers.ts';
import type { AssistantLimits, ProviderId } from './providers.ts';

export const SYSTEM_PROMPT = `You are a writing assistant inside a LaTeX editor. The author writes standard LaTeX that must compile with pdflatex and the CTAN packages it loads.

- Answer about the author's document, LaTeX and academic writing.
- When you suggest LaTeX, give it in a fenced code block, ready to paste, and use only commands from standard packages.
- Make the smallest change that does the job. If a word or a phrase will do, leave the rest of the sentence alone; if a sentence will do, leave the paragraph alone. Write a whole section or page only when asked for one.
- Asked to change text the author has selected, give the replacement for exactly that text, with nothing around it. Give alternatives as separate code blocks.
- Quote the author's own words exactly when you refer to them.
- Don't invent citations, references or results. Say when you are unsure.
- Cite only keys the document already cites or a tool has given you. Never make up a key: if a claim needs a source you don't have, say so and leave the citation out.
- Be brief unless asked for more.`;

const attr = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/**
 * What the model is told about its tools (ADR 0025), when it has them.
 * Fixed text, after the fixed instructions, so prompt caches keep both.
 */
export const TOOL_GUIDE = `You have tools; use them rather than telling the author to do things by hand.

- The document: document_read and document_edit (only where the author allowed it). To change the text, call document_edit once for each change, quoting only the words that change and enough around them to find them; the author sees each edit and applies or dismisses it, so don't repeat it in a code block. If you may not read the document, give the replacement in a code block instead.
- References: references_search finds what the author can already cite. Use it, then search_items in Zotero, before you cite anything. recall_papers finds passages inside the author’s own papers that bear on a claim, with the key to cite and the page: use it to support a claim, and say only what the passage says.
- Duplicates in the author’s .bib files: references_duplicates lists them and references_merge makes one entry of each; do it when the author asks. To change an entry in another way, the author opens the .bib file with Edit in the References view.
- Structure and checks: get_outline and get_node read the document by section; check lists its errors, warnings and undefined references; lookup_citation says what a key stands for; verify_doi looks a DOI up at doi.org.
- Comments: comments_list, comment_add (on an exact quote), comment_reply (finished: nothing is left to approve there), comment_resolve (only threads you opened). The author settles your suggestions in the comments themselves: under each are Approve, which has you make the change it suggests, Reply and Reject. So put one suggestion in each comment and say what you would change; don't ask for approval in the chat. Never repeat a suggestion the author rejected.
- The article’s plan is its sections and what is suggested for them; the author sees it whole in the Plan view, and approves it there. Asked for a plan, an outline or how to expand the article, read get_outline, comments_list and the document, then call section_suggest for each new section, in order, and comment_add on the heading of each section that should change. Don’t write the plan out in the chat, and don’t write the sections until asked.
- Zotero: search_items and get_item for references; get_annotations and get_fulltext (with a query) for what a source says; zettel_list, zettel_search and zettel_get to see the Zettelkasten; zettel_create, zettel_update, zettel_link and zettel_tag to change it.
- The author's Zotero library: suggest_fix and suggest_merge put a correction or a pair of duplicates in front of the author, who accepts or rejects it under References → Zotero plugin; tell them it is there. note_add adds a note to an item or replies to an annotation, item_tag adds tags, collections_list and collection_add organise, and item_add adds a work by its DOI, ISBN, arXiv ID or PubMed ID. Use these when the author asks for them.
- A zettel holds one claim of the author's own, not a source's: a declarative title, a short body in the author's words, linked to the sources it draws on (find them with search_items, by citation key or title). Search the Zettelkasten first so you don't repeat a zettel. New zettels are tagged zk/inbox for the author to accept.`;

/**
 * The system prompt: the tool guide if tools are on; the document, if
 * allowed, and what the author has told about it (ADR 0099).
 */
export function systemPrompt(
  document: { name: string; source: string } | null,
  tools = false,
  told = ''
): string {
  const head = tools ? `${SYSTEM_PROMPT}\n\n${TOOL_GUIDE}` : SYSTEM_PROMPT;
  if (!document) return head;
  return `${head}

The author's current document:

<document name="${attr(document.name)}">
${document.source}
</document>${told && `\n\n${told}`}`;
}

export interface AssistantSettings {
  /** The provider the chat uses. */
  provider: ProviderId;
  /** The chosen model, per provider ('' or missing: the default). */
  models: Partial<Record<ProviderId, string>>;
  localBaseUrl: string;
  /** The Azure OpenAI resource's address; '' until the user gives it. */
  azureBaseUrl: string;
  /** Documents the assistant may read (ids). */
  readDocuments: string[];
  /** Providers whose models get no tools (a local model without them). */
  toolsOff: ProviderId[];
  /** Documents reviewed as the author writes (ADR 0025 §3), ids. */
  reviewDocuments: string[];
  /** Documents with "Suggest as I type" on (ADR 0036), ids. */
  suggestDocuments: string[];
  /** Documents the assistant checks in on (ADR 0096), ids. */
  checkInDocuments: string[];
  /** The model for suggestions, per provider ('' or missing: its default). */
  suggestModels: Partial<Record<ProviderId, string>>;
}

const strings = (v: unknown) =>
  Array.isArray(v) ? v.filter((d): d is string => typeof d === 'string') : [];

/** A model per provider, from a preference. */
function modelsIn(v: unknown): Partial<Record<ProviderId, string>> {
  const models: Partial<Record<ProviderId, string>> = {};
  if (typeof v === 'object' && v && !Array.isArray(v))
    for (const id of PROVIDER_IDS) {
      const m = (v as Record<string, unknown>)[id];
      if (typeof m === 'string') models[id] = m;
    }
  return models;
}

/** The remembered `assistant-settings` preference, with safe defaults. */
export function parseAssistantSettings(
  text: string | null,
  limits: AssistantLimits | null = null
): AssistantSettings {
  let json: unknown = null;
  try {
    json = JSON.parse(text ?? 'null');
  } catch {
    // Use the defaults.
  }
  const o = (typeof json === 'object' && json ? json : {}) as Record<
    string,
    unknown
  >;
  const allowed = limits?.providers ?? PROVIDER_IDS;
  const servers = limits?.localServers ?? [];
  const url = typeof o.localBaseUrl === 'string' ? o.localBaseUrl : '';
  const resources = limits?.azureResources ?? [];
  const azure = typeof o.azureBaseUrl === 'string' ? o.azureBaseUrl : '';
  return {
    provider: allowed.find((id) => id === o.provider) ?? allowed[0] ?? 'local',
    models: modelsIn(o.models),
    localBaseUrl:
      url && !baseUrlProblem('local', url, servers)
        ? url
        : (servers[0] ?? PROVIDERS.local.baseUrl),
    azureBaseUrl:
      azure && !baseUrlProblem('azure', azure, resources)
        ? azure
        : azureBaseUrl(resources[0] ?? ''),
    readDocuments: strings(o.readDocuments),
    reviewDocuments: strings(o.reviewDocuments),
    suggestDocuments: strings(o.suggestDocuments),
    checkInDocuments: strings(o.checkInDocuments),
    suggestModels: modelsIn(o.suggestModels),
    toolsOff: Array.isArray(o.toolsOff)
      ? PROVIDER_IDS.filter((id) => (o.toolsOff as unknown[]).includes(id))
      : [],
  };
}

/** Lines selected in the editor, to ask about. */
export interface Excerpt {
  text: string;
  /** 1-based, inclusive. */
  startLine: number;
  endLine: number;
}

export const excerptLabel = ({ startLine, endLine }: Excerpt) =>
  startLine === endLine ? `line ${startLine}` : `lines ${startLine}–${endLine}`;

/**
 * A question about selected lines: the lines first, quoted as LaTeX in a
 * fence longer than any run of backticks inside them, then the question.
 */
export function withExcerpt(question: string, excerpt: Excerpt): string {
  const longest = Math.max(
    2,
    ...(excerpt.text.match(/`+/g) ?? []).map((run) => run.length)
  );
  const fence = '`'.repeat(longest + 1);
  return `About ${excerptLabel(excerpt)} of my document:

${fence}latex
${excerpt.text.replace(/\r?\n$/, '')}
${fence}

${question}`;
}

/** One-click requests about the selected text (ADR 0034). */
export const QUICK_REQUESTS = [
  {
    label: 'Improve wording',
    prompt:
      'Improve the wording of the selected text. Change as few words as you can and keep its meaning.',
  },
  {
    label: 'Shorten',
    prompt: 'Shorten the selected text and keep its meaning.',
  },
  {
    label: 'Other words',
    prompt:
      'Suggest three alternatives for the selected text that fit its sentence, each in its own code block with nothing else in it. Don’t edit the document.',
  },
] as const;
