import { BaseComponent } from '../../core/base-component.ts';
import { assistant } from '../../assistant/assistant-service.ts';
import type { AssistantState } from '../../assistant/assistant-controller.ts';
import { threadWork } from '../../assistant/threads/thread-work-service.ts';
import { comments } from '../../comments/comments-service.ts';
import { authorLabel } from '../../comments/threads.ts';
import type { Thread } from '../../comments/threads.ts';
import { looseTodos, planRows } from '../../plan/plan.ts';
import type { PlanRow } from '../../plan/plan.ts';
import type { Todo } from '../../plan/marked-comments.ts';
import { plan, suggestPlan } from '../../plan/plan-service.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import { scrollLock } from '../../scroll-lock/scroll-lock-service.ts';
import { uiStore } from '../../store/ui-store.ts';
import '../thread-actions/thread-actions.ts';
import type { ThreadActionsComponent } from '../thread-actions/thread-actions.ts';
import template from './plan-panel.html?raw';
import style from './plan-panel.css?raw';

const words = (n: number) =>
  `${n.toLocaleString('en')} ${n === 1 ? 'word' : 'words'}`;

/** How long after typing the plan is worked out again. */
const PAUSE_MS = 250;

/**
 * The Plan view (ADR 0084): the document's sections with the comments on
 * their headings, and in their places the sections the assistant suggests,
 * to approve, talk about or reject. Nothing here is stored: it is the
 * document and its comments. Text only, never HTML.
 */
export class PlanPanelComponent extends BaseComponent {
  static tagName = 'plan-panel';
  /** Each comment's card, kept so that what is being typed in it stays. */
  cards = new Map<string, HTMLElement>();
  timer: ReturnType<typeof setTimeout> | undefined;
  /** The note being written: its form, and the section it is on. */
  noteForm: { form: HTMLElement; id: string; index: number } | null = null;
  /** Plans being edited, by document: kept when another is opened. */
  drafts = new Map<string, { base: string; text: string }>();
  checkTimer: ReturnType<typeof setTimeout> | undefined;
  /** The chat was asked from here. */
  asked = false;

  constructor() {
    super(template, style);
  }

  init() {
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const goal = $<HTMLTextAreaElement>('.plan-goal');
    const submit = () => {
      const problem = suggestPlan(goal.value);
      if (problem) return this.say(problem);
      this.asked = true;
      goal.value = '';
      this.showAsking(assistant.store.getState());
    };
    $('.plan-ask').addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    goal.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      submit();
    });
    $('.plan-stop').addEventListener('click', () => assistant.stop());
    $('.plan-approve-all').addEventListener(
      'click',
      () => void plan.approveAll()
    );
    $('.plan-reject-all').addEventListener(
      'click',
      () => void plan.rejectAll()
    );
    this.initDoc();
    assistant.store.addEventListener('change', ((
      e: CustomEvent<AssistantState>
    ) => this.showAsking(e.detail)) as EventListener);

    let { source, threads, documentId } = comments.store.getState();
    comments.store.addEventListener('change', () => {
      const s = comments.store.getState();
      if (s.documentId !== documentId) {
        this.say('');
        this.noteForm = null;
      }
      // Typing alone waits for a pause; anything done to a comment shows now.
      const typing = s.source !== source && s.threads.length === threads.length;
      ({ source, threads, documentId } = s);
      clearTimeout(this.timer);
      if (typing) this.timer = setTimeout(() => this.update(), PAUSE_MS);
      else this.update();
    });
    threadWork.store.addEventListener('change', () => this.showWork());
    let open = this.isOpen();
    uiStore.addEventListener('change', () => {
      const was = open;
      open = this.isOpen();
      if (this.stale) this.update();
      // Just opened: where the text is, once it shows.
      if (open && !was) requestAnimationFrame(() => this.follow());
    });
    scrollLock.store.addEventListener('change', () => this.follow());
    this.update();
  }

  /** Something changed while the view was closed. */
  stale = false;

  isOpen(): boolean {
    const { explorerOpen, sideView } = uiStore.getState();
    return explorerOpen && sideView === 'plan';
  }

  /** The sections shown, in order, and where each starts in the source. */
  places: { start: number; line: HTMLElement }[] = [];

  /** Locked scrolling brings the section that is in view (ADR 0093). */
  follow() {
    const { passage } = scrollLock.store.getState();
    if (!passage || this.stale || this.contains(document.activeElement)) return;
    const at =
      this.places.findLast((p) => p.start <= passage.start) ?? this.places[0];
    at?.line.scrollIntoView({ block: 'nearest' });
  }

  say(text: string) {
    const status = this.querySelector('.plan-status')!;
    if (status.textContent !== text) status.textContent = text;
  }

  /** What became of asking for a plan. */
  showAsking({ streaming, error, documentId }: AssistantState) {
    if (!this.asked) return;
    const here = documentId === comments.store.getState().documentId;
    this.querySelector<HTMLElement>('.plan-stop')!.hidden = !streaming;
    this.querySelector<HTMLButtonElement>('.plan-suggest')!.disabled =
      streaming;
    if (streaming) {
      this.say('The assistant is working on the plan…');
      return;
    }
    this.asked = false;
    if (!here) return this.say('');
    if (error) return this.say(error);
    this.say(
      plan.waiting().length
        ? ''
        : 'The assistant suggested nothing here: its answer is in the chat.'
    );
  }

  update() {
    this.stale = !this.isOpen();
    if (this.stale) return;
    const { source, threads, documentId } = comments.store.getState();
    if (this.showDoc(documentId)) return;
    const rows = planRows(source, threads);
    const waiting = plan.waiting().length;
    this.querySelector<HTMLElement>('.plan-empty')!.hidden = rows.length > 0;
    this.querySelector<HTMLElement>('.plan-waiting')!.hidden = !waiting;
    const loose = this.querySelector<HTMLElement>('.plan-loose')!;
    this.showTodos(loose, looseTodos(source));
    loose.hidden = loose.querySelector<HTMLElement>('.plan-todos')!.hidden;
    this.querySelector('.plan-count')!.textContent =
      `${waiting} ${waiting === 1 ? 'suggestion' : 'suggestions'} waiting`;

    // The cards move into the new rows: the box in use keeps the focus.
    const focused = document.activeElement as HTMLElement | null;
    const old = this.cards;
    this.cards = new Map();
    const list = this.querySelector('.plan-rows')!;
    this.followNote(rows);
    this.places = [];
    list.replaceChildren(...rows.map((r) => this.row(r, old)));
    this.showWork();
    if (focused && focused !== document.activeElement && list.contains(focused))
      focused.focus({ preventScroll: true });
  }

  /** The whole plan as Markdown (ADR 0088). */
  initDoc() {
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const input = $<HTMLTextAreaElement>('.plan-doc-text');
    const current = () => comments.store.getState().documentId;
    const close = () => {
      this.drafts.delete(current() ?? '');
      this.update();
      $<HTMLElement>('.plan-edit').focus();
    };
    const save = async () => {
      const id = current();
      const draft = id && this.drafts.get(id);
      if (!draft) return;
      const problem = await plan.save(draft.base, draft.text);
      if (problem) this.showEffect(problem);
      else if (current() === id) close();
      else this.drafts.delete(id);
    };
    $('.plan-edit').addEventListener('click', () => {
      const id = current();
      if (!id) return;
      const base = plan.markdown();
      this.drafts.set(id, { base, text: base });
      this.update();
      input.focus();
      input.setSelectionRange(0, 0);
      input.scrollTop = 0;
    });
    input.addEventListener('input', () => {
      const draft = this.drafts.get(current() ?? '');
      if (draft) draft.text = input.value;
      clearTimeout(this.checkTimer);
      this.checkTimer = setTimeout(() => this.showCheck(), PAUSE_MS);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      void save();
    });
    $('.plan-doc').addEventListener('submit', (e) => {
      e.preventDefault();
      void save();
    });
    $('.plan-doc-cancel').addEventListener('click', close);
  }

  /** True while the open document's plan is being edited as a whole. */
  showDoc(documentId: string | null): boolean {
    const draft = this.drafts.get(documentId ?? '');
    this.querySelector('.plan')!.classList.toggle('editing', !!draft);
    this.querySelector<HTMLElement>('.plan-doc')!.hidden = !draft;
    this.querySelector<HTMLElement>('.plan-edit')!.hidden = !!draft;
    if (!draft) return false;
    // Nothing written yet: it follows the text.
    if (draft.text === draft.base) draft.base = draft.text = plan.markdown();
    const input = this.querySelector<HTMLTextAreaElement>('.plan-doc-text')!;
    if (input.value !== draft.text) input.value = draft.text;
    this.showCheck();
    return true;
  }

  /** What saving would do to the document, before it is done. */
  showCheck() {
    const draft = this.drafts.get(comments.store.getState().documentId ?? '');
    if (!draft) return;
    const made = plan.check(draft.text);
    if ('problem' in made) this.showEffect(made.problem);
    else if (made.steps.length)
      this.showEffect('Saving will change the LaTeX:', made.steps);
    else this.showEffect('Nothing to save yet.');
  }

  showEffect(title: string, steps: string[] = []) {
    this.querySelector('.plan-effect-title')!.textContent = title;
    this.querySelector('.plan-steps')!.replaceChildren(
      ...steps.map((s) => {
        const item = document.createElement('li');
        item.textContent = s;
        item.classList.toggle('plan-step-removes', s.startsWith('Remove '));
        return item;
      })
    );
  }

  row(r: PlanRow, old: Map<string, HTMLElement>): HTMLElement {
    const li = this.clone('.row-template');
    li.style.setProperty('--level', String(r.level - 1));
    li.classList.toggle('suggested', !!r.thread);
    const part = <T extends HTMLElement>(s: string) => li.querySelector<T>(s)!;
    const shown = r.thread ? [r.thread] : r.comments!;
    part('.plan-cards').append(...shown.map((t) => this.card(t, old)));
    this.showTodos(li, r.todos ?? []);
    if (r.thread) {
      part('.plan-line').remove();
      part('.plan-others').remove();
      part('.plan-note').remove();
      return li;
    }
    const heading = part('.plan-heading');
    heading.textContent = [r.number, r.title].filter(Boolean).join(' ');
    heading.addEventListener('click', () => requestReveal(r.heading!));
    this.places.push({ start: r.heading!.start, line: part('.plan-line') });
    this.showNote(li, r);
    const tag = part('.plan-tag');
    tag.hidden = !r.empty;
    if (r.empty)
      tag.textContent = r.comments!.some((t) => t.section?.added)
        ? 'approved, not written'
        : 'not written';
    part('.plan-words').textContent = r.empty ? '' : words(r.words!);
    const others = part('.plan-others');
    const n = r.others!.length;
    others.hidden = !n;
    if (n)
      others.textContent = `${n} ${n === 1 ? 'comment' : 'comments'} in the text`;
    others.addEventListener('click', () => {
      comments.focus(r.others![0].id);
      requestReveal(r.others![0].anchor);
    });
    return li;
  }

  /**
   * The section the open note is on may have been renamed, or be gone: the
   * form goes to the one in its place, so what is typed isn't lost.
   */
  followNote(rows: PlanRow[]) {
    const { noteForm } = this;
    if (!noteForm) return;
    const sections = rows.filter((r) => !r.thread);
    const at = sections.findIndex((r) => r.id === noteForm.id);
    noteForm.index =
      at >= 0 ? at : Math.min(noteForm.index, sections.length - 1);
    const id = sections[noteForm.index]?.id;
    if (id) noteForm.id = id;
  }

  /** The author's note on a section (ADR 0087), or the form to write it. */
  showNote(li: HTMLElement, { id, title, note }: PlanRow) {
    const part = (s: string) => li.querySelector<HTMLElement>(s)!;
    const writing = this.noteForm?.id === id ? this.noteForm!.form : null;
    const shown = part('.plan-note');
    part('.plan-note-add').hidden = !!note || !!writing;
    part('.plan-note-add').setAttribute('aria-label', `Add note to “${title}”`);
    shown.hidden = !note || !!writing;
    shown.setAttribute('aria-label', `Note on “${title}”`);
    part('.plan-note-text').textContent = note!;
    if (writing) {
      writing
        .querySelector('textarea')!
        .setAttribute('aria-label', `Note on “${title}”`);
      shown.after(writing);
    }
    const write = () => this.writeNote(id!, note!);
    part('.plan-note-add').addEventListener('click', write);
    part('.plan-note-edit').addEventListener('click', write);
    part('.plan-note-remove').addEventListener('click', () => {
      this.say(plan.setNote(id!, '') ?? '');
      this.update();
    });
  }

  writeNote(id: string, note: string) {
    const form = this.clone('.note-template');
    const input = form.querySelector('textarea')!;
    input.value = note;
    const close = () => {
      this.noteForm = null;
      this.update();
    };
    const save = () => {
      const problem = plan.setNote(this.noteForm!.id, input.value);
      form.querySelector('.plan-note-problem')!.textContent = problem ?? '';
      if (!problem) close();
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      save();
    });
    form.querySelector('.plan-note-cancel')!.addEventListener('click', close);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      save();
    });
    this.noteForm = { form, id, index: 0 };
    this.update();
    input.focus();
  }

  /** What the LaTeX says is still to do (ADR 0086): a click goes to it. */
  showTodos(where: HTMLElement, todos: Todo[]) {
    const list = where.querySelector<HTMLElement>('.plan-todos')!;
    list.hidden = !todos.length;
    list.replaceChildren(
      ...todos.map((t) => {
        const item = this.clone('.todo-template');
        item.querySelector('.plan-todo-marker')!.textContent = t.marker;
        item.querySelector('.plan-todo-text')!.textContent = t.text;
        item
          .querySelector('button')!
          .addEventListener('click', () => requestReveal(t));
        return item;
      })
    );
  }

  card(t: Thread, old: Map<string, HTMLElement>): HTMLElement {
    const card = old.get(t.id) ?? this.newCard(t.id);
    this.cards.set(t.id, card);
    const { section } = t;
    const title = card.querySelector<HTMLElement>('.plan-card-title')!;
    title.textContent = section && !section.added ? section.title : '';
    title.hidden = !title.textContent;
    const about = card.querySelector<HTMLElement>('.plan-about')!;
    about.textContent = section?.about ?? '';
    about.hidden = !section?.about;
    card.setAttribute(
      'aria-label',
      section && !section.added
        ? `Suggested section “${section.title}”`
        : `Comment on “${t.anchor.quote.slice(0, 80)}”`
    );
    // A suggested section's first message is its title and what it is about.
    const list = card.querySelector('.plan-messages')!;
    const messages = t.messages.slice(section ? 1 : 0);
    for (const m of messages.slice(list.childElementCount)) {
      const item = this.clone('.message-template');
      item.querySelector('.message-author')!.textContent = authorLabel(m);
      item.querySelector('.message-text')!.textContent = m.text;
      list.append(item);
    }
    return card;
  }

  newCard(id: string): HTMLElement {
    const card = this.clone('.card-template');
    const input = card.querySelector('textarea')!;
    const send = () => {
      if (!input.value.trim()) return;
      const { value } = input;
      input.value = '';
      threadWork.reply(id, value);
    };
    card.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      send();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      send();
    });
    return card;
  }

  /** What each card offers, and what the assistant is doing about it. */
  showWork() {
    const { threads } = comments.store.getState();
    for (const t of threads)
      this.cards
        .get(t.id)
        ?.querySelector<ThreadActionsComponent>('thread-actions')
        ?.show(t);
  }

  clone(selector: string): HTMLElement {
    return this.querySelector<HTMLTemplateElement>(
      selector
    )!.content.firstElementChild!.cloneNode(true) as HTMLElement;
  }
}

if (!customElements.get(PlanPanelComponent.tagName)) {
  customElements.define(PlanPanelComponent.tagName, PlanPanelComponent);
}
