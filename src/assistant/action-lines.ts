/**
 * What the assistant did, in words (#261, ADR 0097): its tool calls as lines
 * such as “Replied to 3 comments”, each with the comments to link to, and the
 * calls themselves kept for whoever wants to look. Pure.
 */
import type { ChatMessage, ToolCall } from './providers.ts';
import { callLine, resultLine } from './tool-lines.ts';

/** One kind of action: done, done n times, and as in “Couldn’t …”. */
type Words = [done: string, times: (n: number) => string, todo: string];

const each =
  (verb: string, things: string) =>
  (n: number): string =>
    `${verb} ${n} ${things}`;
/** Doing it again is not worth a count. */
const once = (done: string, todo: string): Words => [done, () => done, todo];

const COMMENTED: Words = [
  'Added a comment',
  each('Added', 'comments'),
  'add a comment',
];
const CHANGED: Words = [
  'Suggested a change',
  each('Suggested', 'changes'),
  'suggest a change',
];
const READ = once('Read the document', 'read the document');

const WORDS: Record<string, Words> = {
  document_read: READ,
  get_outline: READ,
  get_node: READ,
  get_source: READ,
  check: once('Checked the document', 'check the document'),
  export_project: once('Read the project’s files', 'read the project’s files'),
  document_edit: CHANGED,
  propose_edit: CHANGED,
  apply_edit: [
    'Changed the text',
    each('Made', 'changes to the text'),
    'change the text',
  ],
  save_version: once('Saved a version', 'save a version'),
  comments_list: once('Read the comments', 'read the comments'),
  comment_add: COMMENTED,
  comment_reply: [
    'Replied to a comment',
    each('Replied to', 'comments'),
    'reply to a comment',
  ],
  comment_resolve: [
    'Closed a comment',
    each('Closed', 'comments'),
    'close a comment',
  ],
  section_suggest: [
    'Suggested a section',
    each('Suggested', 'sections'),
    'suggest a section',
  ],
  section_revise: [
    'Revised a suggested section',
    each('Revised', 'suggested sections'),
    'revise a suggested section',
  ],
  references_search: once('Searched your references', 'search your references'),
  lookup_citation: once('Looked up a citation', 'look up a citation'),
  references_duplicates: once(
    'Looked for duplicate references',
    'look for duplicate references'
  ),
  references_merge: once(
    'Merged duplicate references',
    'merge duplicate references'
  ),
  recall_papers: once('Searched your papers', 'search your papers'),
  verify_doi: once('Checked a DOI', 'check a DOI'),
  add_reference: [
    'Added a reference',
    each('Added', 'references'),
    'add a reference',
  ],
  search_items: once('Searched Zotero', 'search Zotero'),
  get_item: once('Read an item in Zotero', 'read an item in Zotero'),
  get_annotations: once('Read your annotations', 'read your annotations'),
  get_fulltext: once('Read a paper in Zotero', 'read a paper in Zotero'),
  remember: once('Noted what you said', 'note what you said'),
  zettel_create: ['Made a zettel', each('Made', 'zettels'), 'make a zettel'],
};

/** `item_tag` → “Used “item tag””: an extension's or the plugin's tool. */
function wordsFor(name: string): Words {
  if (Object.hasOwn(WORDS, name)) return WORDS[name];
  const plain = name.replace(/[_.:/-]+/g, ' ').trim();
  return once(`Used “${plain}”`, `use “${plain}”`);
}

/** Why it failed, for the failures an author can make sense of. */
const REASONS: [RegExp, string][] = [
  [/^No comment thread/, 'it isn’t there any more'],
  [/quote (is not in|was not found)/, 'the words it quoted aren’t there'],
  [/that quote occurs/i, 'the words it quoted are there more than once'],
  [
    /hasn’t allowed you to read/,
    'it may not read this document. You can allow it in the assistant’s settings',
  ],
  [/has changed since/, 'the text had changed'],
  [/^Stopped before running/, 'it was stopped'],
  [/^Not run/, 'the answer ended first'],
];

/** A known reason, or what the Zotero plugin said, which is meant for people. */
const reason = (said: string): string =>
  REASONS.find(([r]) => r.test(said))?.[1] ??
  /^(?=.*\bZotero\b)[^{}]{1,300}$/.exec(said)?.[0] ??
  '';

export interface ActionLine {
  text: string;
  failed: boolean;
  /** The comments it was about, each once: link to those still there. */
  threads: string[];
  /** The calls and their results, as they were. */
  raw: string[];
}

type Result = Extract<ChatMessage, { role: 'tool' }>;

/** The comment a call was about: named in it, or opened by it. */
function threadOf(call: ToolCall | undefined, m: Result): string | null {
  const given = call?.input.thread_id;
  if (typeof given === 'string') return given;
  if (!/^(comment_add|section_suggest)$/.test(m.name)) return null;
  try {
    const v = JSON.parse(m.content) as { thread_id?: unknown } | null;
    return typeof v?.thread_id === 'string' ? v.thread_id : null;
  } catch {
    return null;
  }
}

/**
 * The lines for a run of tool results, in order, the same action in a row as
 * one line. `calls` are the calls they answer. An edit proposed in the chat
 * has its own card, so it has no line.
 */
export function actionLines(
  calls: ToolCall[],
  results: Result[]
): ActionLine[] {
  const lines: (ActionLine & { done: string; count: number })[] = [];
  for (const m of results) {
    if (m.edit) continue;
    const call = calls.find((c) => c.id === m.callId);
    const [done, times, todo] = wordsFor(m.name);
    const raw = [...(call ? [callLine(call)] : [m.name]), resultLine(m)];
    const thread = threadOf(call, m);
    const last = lines.at(-1);
    if (!m.isError && last && !last.failed && last.done === done) {
      last.count++;
      // Two replies in one comment are one comment replied to.
      if (thread && !last.threads.includes(thread)) last.threads.push(thread);
      const n = last.threads.length || last.count;
      last.text = n > 1 ? times(n) : done;
      last.raw.push(...raw);
      continue;
    }
    const why = m.isError ? reason(m.content) : '';
    lines.push({
      text: m.isError ? `Couldn’t ${todo}${why ? `: ${why}` : ''}` : done,
      failed: !!m.isError,
      threads: thread ? [thread] : [],
      raw,
      done,
      count: 1,
    });
  }
  return lines.map(({ text, failed, threads, raw }) => ({
    text,
    failed,
    threads,
    raw,
  }));
}

/** What a message of the conversation shows of the tools in it. */
export interface Shown {
  /** Nothing to show: its tools are in an earlier message's lines. */
  hidden: boolean;
  lines: ActionLine[];
  /** Calls without an answer yet. */
  working: boolean;
}

/**
 * The lines for each message of a conversation. The results between two
 * things the assistant says are one run, shown where the first of them is,
 * however many rounds it took.
 */
export function shownTools(messages: ChatMessage[]): Shown[] {
  const out = messages.map((): Shown => ({
    hidden: false,
    lines: [],
    working: false,
  }));
  let run: { at: number; calls: ToolCall[]; results: Result[] } | null = null;
  const end = () => {
    if (run) out[run.at].lines = actionLines(run.calls, run.results);
    run = null;
  };
  let calls: ToolCall[] = [];
  messages.forEach((m, i) => {
    if (m.role !== 'tool') {
      const silent = m.role === 'assistant' && !m.content.trim();
      if (!silent) end();
      calls = m.role === 'assistant' ? (m.toolCalls ?? []) : [];
      const answered = new Set<string>();
      for (let j = i + 1; messages[j]?.role === 'tool'; j++)
        answered.add((messages[j] as Result).callId);
      out[i].working = calls.some((c) => !answered.has(c.id));
      out[i].hidden = silent && calls.length > 0 && !out[i].working;
      return;
    }
    // A proposed edit is a card of its own, in its place.
    if (m.edit) return end();
    out[i].hidden = !!run;
    run ??= { at: i, calls: [], results: [] };
    run.calls.push(...calls.filter((c) => c.id === m.callId));
    run.results.push(m);
  });
  end();
  return out;
}
