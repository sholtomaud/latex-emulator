import { BaseComponent } from '../../core/base-component.ts';
import {
  citeChecker,
  workspaceActions,
} from '../../workspace/workspace-service.ts';
import { uiStore } from '../../store/ui-store.ts';
import type { UiState } from '../../store/ui-store.ts';
import { bibStore } from '../../store/bib-store.ts';
import { documentStore } from '../../store/document-store.ts';
import {
  assistant,
  assistantKeys,
  proposals,
} from '../../assistant/assistant-service.ts';
import { changedPart } from '../../assistant/edits.ts';
import type { EditStatus, ProposedEdit } from '../../assistant/edits.ts';
import { citeNote } from '../../assistant/cite-notes.ts';
import { renameCiteKey } from '../../references/cite-check.ts';
import { writer } from '../../assistant/assistant-controller.ts';
import type { AssistantState } from '../../assistant/assistant-controller.ts';
import type { AiSource } from '../../ai-use/provenance.ts';
import { PROVIDER_IDS, PROVIDERS } from '../../assistant/providers.ts';
import { policy } from '../../policy/policy-service.ts';
import type { ProviderId } from '../../assistant/providers.ts';
import { splitFences } from '../../assistant/fences.ts';
import { shownTools } from '../../assistant/action-lines.ts';
import type { ActionLine } from '../../assistant/action-lines.ts';
import { review } from '../../assistant/review-service.ts';
import { inlineSuggester } from '../../assistant/inline-service.ts';
import { inlineStatus } from '../../assistant/inline/inline-suggester.ts';
import { reviewStatus } from '../../assistant/review/review-controller.ts';
import type { ReviewState } from '../../assistant/review/review-controller.ts';
import { QUICK_REQUESTS, excerptLabel } from '../../assistant/context.ts';
import {
  editorBridge,
  requestInsert,
  requestReveal,
} from '../../store/editor-bridge.ts';
import type { EditorBridgeState } from '../../store/editor-bridge.ts';
import {
  MAX_WIDTH,
  MIN_WIDTH,
  resizeByKey,
  widthFromPointer,
} from '../../assistant/pane.ts';
import {
  Dismissals,
  pointsToSetup,
  privacyNote,
  privacySummary,
} from '../../assistant/pane-status.ts';
import { comments } from '../../comments/comments-service.ts';
import { isSuggestedSection } from '../../comments/threads.ts';
import type { Thread } from '../../comments/threads.ts';
import { showKeys } from '../../palette/palette-service.ts';
import '../edit-reply/edit-reply.ts';
import '../check-in-settings/check-in-settings.ts';
import '../shared-notes/shared-notes.ts';
import '../focus-list/focus-list.ts';
import type { EditReplyComponent } from '../edit-reply/edit-reply.ts';
import template from './assistant-panel.html?raw';
import style from './assistant-panel.css?raw';

/** What a link to a comment says: the section it suggests, or its text. */
function threadTitle(t: Thread): string {
  if (t.section) return t.section.title;
  const quote = t.anchor.quote.replace(/\s+/g, ' ').trim();
  return `“${quote.length > 50 ? `${quote.slice(0, 49)}…` : quote}”`;
}

/**
 * The secondary side bar (ADR 0022) holding the writing assistant's chat
 * (ADR 0023): pinned beside the preview or floating over it, resizable from
 * its left edge, with the conversation of the open document. Replies are
 * shown as text (code blocks as code), never as HTML.
 */
export class AssistantPanelComponent extends BaseComponent {
  static tagName = 'assistant-panel';

  constructor() {
    super(template, style);
  }

  init() {
    showKeys(this);
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const close = $<HTMLButtonElement>('.assistant-close');
    const pin = $<HTMLButtonElement>('.assistant-pin');
    const clear = $<HTMLButtonElement>('.assistant-clear');
    const handle = $<HTMLElement>('.assistant-resize');
    const provider = $<HTMLSelectElement>('.assistant-provider');
    const modelName = $<HTMLElement>('.assistant-model-name');
    const read = $<HTMLInputElement>('.assistant-read');
    const consentNote = $<HTMLElement>('.assistant-consent-note');
    const scroll = $<HTMLElement>('.assistant-scroll');
    const empty = $<HTMLElement>('.assistant-empty');
    const list = $<HTMLOListElement>('.assistant-messages');
    const error = $<HTMLElement>('.assistant-error');
    const form = $<HTMLFormElement>('.assistant-composer');
    const input = $<HTMLTextAreaElement>('.assistant-input');
    const send = $<HTMLButtonElement>('.assistant-send');
    const stop = $<HTMLButtonElement>('.assistant-stop');
    const actionTemplate = $<HTMLTemplateElement>('.action-template');
    const messageTemplate = $<HTMLTemplateElement>('.message-template');
    const codeTemplate = $<HTMLTemplateElement>('.code-template');
    const attachment = $<HTMLElement>('.assistant-attachment');
    const attachmentLabel = $<HTMLElement>('.assistant-attachment-label');
    const askSelection = $<HTMLButtonElement>('.assistant-ask-selection');
    const quick = $<HTMLElement>('.assistant-quick');
    const applyAll = $<HTMLButtonElement>('.assistant-apply-all');
    const editTemplate = $<HTMLTemplateElement>('.edit-template');
    const noteTemplate = $<HTMLTemplateElement>('.cite-note-template');
    const reviewOn = $<HTMLInputElement>('.assistant-review-on');
    const suggestOn = $<HTMLInputElement>('.assistant-suggest-on');
    const reviewAll = $<HTMLButtonElement>('.assistant-review-all');
    const reviewStop = $<HTMLButtonElement>('.assistant-review-stop');
    const reviewLine = $<HTMLElement>('.assistant-review-status');
    const settings = $<HTMLElement>('.assistant-settings');
    const settingsButton = $<HTMLButtonElement>('.assistant-settings-open');
    const summary = $<HTMLButtonElement>('.assistant-summary');
    const problem = $<HTMLElement>('.assistant-problem');
    const problemText = $<HTMLElement>('.assistant-problem-text');
    const problemFix = $<HTMLButtonElement>('.assistant-problem-fix');

    // The settings open over the chat, which has the rest of the pane
    // (#220). Escape, or going anywhere else, closes them.
    const showSettings = (open: boolean) => {
      settings.hidden = !open;
      settingsButton.setAttribute('aria-expanded', String(open));
      if (open) provider.focus();
    };
    const elsewhere = (e: Event) => {
      const at = e.target as Node;
      if (
        !settings.hidden &&
        !settings.contains(at) &&
        !settingsButton.contains(at) &&
        !summary.contains(at)
      )
        showSettings(false);
    };
    settingsButton.addEventListener('click', () =>
      showSettings(!!settings.hidden)
    );
    summary.addEventListener('click', () => showSettings(!!settings.hidden));
    document.addEventListener('pointerdown', elsewhere);
    document.addEventListener('focusin', elsewhere);
    this.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || settings.hidden) return;
      e.preventDefault();
      showSettings(false);
      settingsButton.focus();
    });

    // The reviewing agent (ADR 0025 §3): it needs to read the document.
    reviewOn.addEventListener('change', () =>
      assistant.setReviewing(reviewOn.checked)
    );
    suggestOn.addEventListener('change', () =>
      assistant.setSuggesting(suggestOn.checked)
    );
    reviewAll.addEventListener('click', () => review.reviewWhole());
    reviewStop.addEventListener('click', () => review.stop());
    const showReview = () => {
      const a = assistant.store.getState();
      const r: ReviewState = review.store.getState();
      reviewOn.checked = a.reviewing;
      reviewOn.disabled = !a.mayRead;
      reviewAll.disabled = !a.mayRead || r.whole;
      const why = a.mayRead
        ? ''
        : 'Let the assistant read this document first.';
      reviewOn.parentElement!.title = why;
      reviewAll.title = why;
      suggestOn.checked = a.suggesting;
      suggestOn.disabled = !a.mayRead;
      suggestOn.parentElement!.title = why;
      reviewStop.hidden = !r.whole && r.reviewing === null;
      const suggestions = inlineStatus(inlineSuggester.store.getState());
      reviewLine.textContent = [reviewStatus(r), suggestions]
        .filter(Boolean)
        .join(' ');

      // What stopped, over the message box until it is put away; the mark
      // on the settings stays until it is fixed.
      const wrong = [r.error && reviewStatus(r), suggestions]
        .filter(Boolean)
        .join(' ');
      const shown = dismissals.show(wrong);
      problem.hidden = !shown;
      if (problemText.textContent !== shown) problemText.textContent = shown;
      problemFix.hidden = !pointsToSetup(shown);
      const attention =
        !!wrong || !!assistant.providerProblem(a.settings.provider);
      settingsButton.querySelector<HTMLElement>('.assistant-badge')!.hidden =
        !attention;
      settingsButton.setAttribute(
        'aria-label',
        `Assistant settings${attention ? ' (needs attention)' : ''}`
      );
    };
    const dismissals = new Dismissals();
    $('.assistant-problem-dismiss').addEventListener('click', () => {
      dismissals.dismiss(problemText.textContent ?? '');
      showReview();
      input.focus();
    });
    review.store.addEventListener('change', showReview);
    inlineSuggester.store.addEventListener('change', showReview);

    // Ask about the editor's selection (ADR 0023): attach it to the next
    // question, from here or with Ctrl/⌘+Shift+A in the editor.
    $('.assistant-attachment-remove').addEventListener('click', () => {
      assistant.attach(null);
      input.focus();
    });
    askSelection.addEventListener('click', () => {
      const { selection } = editorBridge.getState();
      if (selection) assistant.attach(selection, { focus: true });
    });
    assistant.store.addEventListener('focus-composer', () => input.focus());

    // One-click requests about the selection (ADR 0034).
    for (const { label, prompt } of QUICK_REQUESTS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'assistant-link';
      button.textContent = label;
      button.addEventListener('click', () => {
        const { selection } = editorBridge.getState();
        if (!selection) return;
        assistant.attach(selection);
        void assistant.send(prompt, documentStore.getState().source);
      });
      quick.append(button);
    }
    // Each finds its own place again after the ones before it.
    applyAll.addEventListener('click', () => {
      for (const edit of proposals.pending()) proposals.apply(edit);
    });

    // Sections it suggested wait in the Plan view (ADR 0084).
    const openPlan = $<HTMLButtonElement>('.assistant-open-plan');
    openPlan.addEventListener('click', () => workspaceActions.showView('plan'));
    const showPlan = () => {
      const { explorerOpen, sideView } = uiStore.getState();
      const n = comments.store
        .getState()
        .threads.filter(isSuggestedSection).length;
      openPlan.hidden = !n || (explorerOpen && sideView === 'plan');
      openPlan.textContent = `See the plan: ${n} suggested ${n === 1 ? 'section' : 'sections'}`;
    };
    showPlan();
    comments.store.addEventListener('change', showPlan);
    uiStore.addEventListener('change', showPlan);

    // Insert a suggested block at the cursor, replacing the selection.
    const showInsert = (button: HTMLButtonElement) => {
      const replace = !!editorBridge.getState().selection;
      button.textContent = replace ? 'Replace selection' : 'Insert';
      button.setAttribute(
        'aria-label',
        replace
          ? 'Replace the selection with this code'
          : 'Insert this code at the cursor'
      );
      button.disabled = uiStore.getState().readOnly;
    };
    const showQuick = () => {
      quick.hidden =
        !editorBridge.getState().selection ||
        assistant.store.getState().streaming;
    };
    const showSelection = ({ selection }: EditorBridgeState) => {
      askSelection.hidden = !selection;
      showQuick();
      if (selection)
        askSelection.textContent = `Ask about the selection (${excerptLabel(selection)})`;
      for (const b of list.querySelectorAll<HTMLButtonElement>('.code-insert'))
        showInsert(b);
    };

    close.addEventListener('click', () => {
      workspaceActions.closeAssistant();
      // The panel is gone: give focus back to the button that opens it.
      document.querySelector<HTMLElement>('.assistant-toggle')?.focus();
    });
    pin.addEventListener('click', () =>
      workspaceActions.setAssistantPinned(!uiStore.getState().assistantPinned)
    );
    clear.addEventListener('click', () => void assistant.clear());
    const openSetup = () => {
      const ui = uiStore.getState();
      if (!ui.explorerOpen || ui.sideView !== 'assistant')
        workspaceActions.showView('assistant');
      showSettings(false);
    };
    $('.assistant-setup-open').addEventListener('click', openSetup);
    problemFix.addEventListener('click', openSetup);

    // The left edge: drag it, or use the arrow keys (a window splitter).
    const setWidth = (w: number) => workspaceActions.setAssistantWidth(w);
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      // Floating beside a pinned preview, it ends at the preview's edge.
      const aside = window.innerWidth - this.getBoundingClientRect().right;
      const move = (ev: PointerEvent) =>
        setWidth(widthFromPointer(ev.clientX + aside, window.innerWidth));
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
    handle.addEventListener('keydown', (e) => {
      const w = resizeByKey(
        e.key,
        uiStore.getState().assistantWidth,
        window.innerWidth
      );
      if (w === null) return;
      e.preventDefault();
      setWidth(w);
    });
    handle.setAttribute('aria-valuemin', String(MIN_WIDTH));
    handle.setAttribute('aria-valuemax', String(MAX_WIDTH));

    const showPane = ({ assistantPinned, assistantWidth }: UiState) => {
      pin.setAttribute('aria-pressed', String(assistantPinned));
      pin.title = assistantPinned
        ? 'Pinned: it has its own column where there is room. Unpin to let it float.'
        : 'Floating; it closes when you go back to the editor. Pin it to give it its own column.';
      handle.setAttribute('aria-valuenow', String(assistantWidth));
    };
    showPane(uiStore.getState());
    uiStore.addEventListener('change', ((e: CustomEvent<UiState>) =>
      showPane(e.detail)) as EventListener);

    for (const id of policy?.assistant.providers ?? PROVIDER_IDS) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = PROVIDERS[id].name;
      provider.append(option);
    }
    provider.addEventListener('change', () =>
      assistant.setProvider(provider.value as ProviderId)
    );
    read.addEventListener('change', () => assistant.allowReading(read.checked));

    const submit = () => {
      const text = input.value;
      if (!text.trim()) return;
      input.value = '';
      void assistant.send(text, documentStore.getState().source);
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        submit();
      }
    });
    stop.addEventListener('click', () => assistant.stop());

    const atBottom = () =>
      scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 24;

    /**
     * What is known of the citations in a suggestion (ADR 0034): nothing
     * for those in the library; for the rest, where they are, or what to
     * cite instead. `use` puts another key in the suggestion.
     */
    const noteRenderers = new Map<HTMLElement, () => void>();
    const citeNotes = (
      host: HTMLElement,
      text: () => string,
      use: (from: string, to: string) => void
    ) => {
      let shown = '';
      const draw = () => {
        const checks = citeChecker
          .keysIn(text())
          .map((key) => citeChecker.view(key))
          .filter((c) => c.state !== 'library');
        const now = JSON.stringify(checks);
        if (now === shown) return;
        shown = now;
        host.replaceChildren(
          ...checks.map((c) => {
            const note = noteTemplate.content.firstElementChild!.cloneNode(
              true
            ) as HTMLElement;
            note.dataset.state = c.state;
            note.querySelector('.cite-note-text')!.textContent = citeNote(c);
            const options = note.querySelector('.cite-note-options')!;
            const option = (label: string, about: string, act: () => void) => {
              const li = document.createElement('li');
              const button = document.createElement('button');
              button.type = 'button';
              button.className = 'assistant-link';
              button.textContent = label;
              button.addEventListener('click', act);
              li.append(button, about ? ` ${about}` : '');
              options.append(li);
            };
            for (const x of c.candidates)
              option(
                `Use ${x.key}`,
                `${`${x.authors} ${x.year}`.trim()}, ${x.title}`,
                () => {
                  void citeChecker.adopt(x);
                  use(c.key, x.key);
                  draw();
                }
              );
            if (['unchecked', 'no-zotero', 'failed'].includes(c.state))
              option('Look in Zotero', '', () => void citeChecker.check(c.key));
            return note;
          })
        );
      };
      noteRenderers.set(host, draw);
      draw();
    };
    const drawNotes = () => {
      // Notes arrive after the reply: stay at the bottom if there.
      const stay = atBottom();
      for (const [host, draw] of noteRenderers)
        if (host.isConnected) draw();
        else noteRenderers.delete(host);
      if (stay) scroll.scrollTop = scroll.scrollHeight;
    };
    citeChecker.addEventListener('change', drawNotes);
    bibStore.addEventListener('change', drawNotes);

    const EDIT_STATUS: Record<EditStatus, string> = {
      pending: '',
      applied: 'Applied.',
      dismissed: 'Dismissed.',
      gone: 'Not applied: this text has changed since.',
    };
    /** A proposed edit: what goes and what comes, to apply or dismiss. */
    const renderEdit = (body: HTMLElement, edit: ProposedEdit) => {
      const card = editTemplate.content.firstElementChild!.cloneNode(
        true
      ) as HTMLElement;
      const part = <T extends HTMLElement>(s: string) =>
        card.querySelector<T>(s)!;
      const show = () => {
        const { before, removed, added, after } = changedPart(
          edit.quote,
          edit.text
        );
        const del = document.createElement('del');
        del.textContent = removed;
        const ins = document.createElement('ins');
        ins.textContent = added;
        part('.edit-text').replaceChildren(before, del, ins, after);
      };
      show();
      part('.edit-reason').textContent = edit.reason;
      card.dataset.status = edit.status;
      part('.edit-status').textContent = EDIT_STATUS[edit.status];
      const pending = edit.status === 'pending';
      part('.edit-actions').hidden = !pending;
      if (pending) {
        const apply = part<HTMLButtonElement>('.edit-apply');
        apply.disabled = uiStore.getState().readOnly;
        apply.addEventListener('click', () => proposals.apply(edit));
        part('.edit-dismiss').addEventListener('click', () =>
          proposals.dismiss(edit)
        );
        part('.edit-show').addEventListener('click', () => requestReveal(edit));
        citeNotes(
          part('.cite-notes'),
          () => edit.text,
          (from, to) => {
            edit.text = renameCiteKey(edit.text, from, to);
            show();
          }
        );
      }
      body.replaceChildren(card);
      // In the page, where it is a component (ADR 0092).
      const reply = part<EditReplyComponent>('edit-reply');
      reply.edit = edit;
      reply.hidden = !pending;
    };

    /** What the assistant did (ADR 0097), with links to the comments. */
    const renderActions = (body: HTMLElement, lines: ActionLine[]) => {
      body.replaceChildren(
        ...lines.map((l) => {
          const el = actionTemplate.content.firstElementChild!.cloneNode(
            true
          ) as HTMLElement;
          el.classList.toggle('failed', l.failed);
          el.querySelector('.action-text')!.textContent = l.text;
          const links = el.querySelector<HTMLElement>('.action-links')!;
          links.hidden = !l.threads.length;
          for (const id of l.threads) {
            const thread = () =>
              comments.store.getState().threads.find((t) => t.id === id);
            const t = thread();
            const item = document.createElement('li');
            links.append(item);
            if (!t || comments.isLost(t)) {
              item.textContent = t
                ? `${threadTitle(t)} (its text is gone)`
                : 'One that isn’t there any more';
              continue;
            }
            const link = document.createElement('button');
            link.type = 'button';
            link.className = 'assistant-link';
            link.textContent = threadTitle(t);
            link.addEventListener('click', () => {
              const now = thread();
              if (!now) return;
              requestReveal(now.anchor);
              comments.focus(id);
            });
            item.append(link);
          }
          el.querySelector('.action-raw')!.textContent = l.raw.join('\n');
          return el;
        })
      );
    };

    const renderBody = (
      body: HTMLElement,
      text: string,
      role: 'user' | 'assistant',
      /** Still arriving: a key may be half written. */
      live: boolean,
      /** Which model wrote it (ADR 0040). */
      by: () => AiSource | null
    ) => {
      body.replaceChildren();
      for (const seg of splitFences(text)) {
        if (seg.kind === 'text') {
          const p = document.createElement('div');
          p.className = 'message-text';
          p.textContent = seg.text.replace(/^\n+|\n+$/g, '');
          if (p.textContent) body.append(p);
          continue;
        }
        const block = codeTemplate.content.firstElementChild!.cloneNode(
          true
        ) as HTMLElement;
        const code = block.querySelector('code')!;
        code.textContent = seg.text;
        if (seg.lang) block.dataset.lang = seg.lang;
        const insert = block.querySelector<HTMLButtonElement>('.code-insert')!;
        if (role === 'user') insert.remove();
        else {
          showInsert(insert);
          insert.addEventListener('click', () => {
            requestInsert(seg.text, by());
            // Works it cites that only Zotero has join the library.
            void citeChecker.ensure(seg.text);
          });
          if (!live)
            citeNotes(
              block.querySelector('.cite-notes')!,
              () => seg.text,
              (from, to) => {
                seg.text = renameCiteKey(seg.text, from, to);
                code.textContent = seg.text;
              }
            );
        }
        const copy = block.querySelector<HTMLButtonElement>('.code-copy')!;
        copy.setAttribute('aria-label', 'Copy code');
        copy.addEventListener('click', () => {
          void navigator.clipboard?.writeText(seg.text).then(
            () => (copy.textContent = 'Copied'),
            () => (copy.textContent = 'Copy failed')
          );
        });
        body.append(block);
      }
    };

    // The comments linked to may be settled or lose their text meanwhile.
    const actionsKey = (lines: ActionLine[]) => {
      const { threads } = comments.store.getState();
      return JSON.stringify(
        lines.map((l) => [
          l,
          l.threads.map((id) => {
            const t = threads.find((x) => x.id === id);
            return t && [threadTitle(t), comments.isLost(t)];
          }),
        ])
      );
    };

    let lastDraft = '';
    const render = (s: AssistantState) => {
      const p = s.settings.provider;
      provider.value = p;
      const cfg = assistant.config(p);
      modelName.textContent = cfg.model || 'server’s model';
      modelName.title = cfg.model;
      read.checked = s.mayRead;
      read.disabled = !s.documentId;
      const facts = {
        provider: PROVIDERS[p].name,
        mayRead: s.mayRead,
        suggesting: s.suggesting,
        checkingIn: s.checkingIn,
        suggestModel: assistant.suggestConfig().model,
        ready: !assistant.providerProblem(p),
      };
      consentNote.textContent = privacyNote(facts);
      summary.textContent = privacySummary(facts);
      // Keep the view at the bottom while a reply arrives, unless the
      // reader has scrolled up.
      const stay = atBottom();
      const items = [...list.children] as HTMLElement[];
      const tools = shownTools(s.messages);
      s.messages.forEach((m, i) => {
        let li = items[i];
        if (!li) {
          li = messageTemplate.content.firstElementChild!.cloneNode(
            true
          ) as HTMLElement;
          list.append(li);
        }
        li.className = `message ${m.role}`;
        if (m.role === 'tool') {
          li.classList.toggle('edit', !!m.edit);
        }
        const role = li.querySelector<HTMLElement>('.message-role')!;
        role.textContent =
          m.role === 'user' ? 'You' : m.role === 'tool' ? '' : 'Assistant';
        role.hidden = m.role === 'tool';
        const body = li.querySelector<HTMLElement>('.message-body')!;
        const shown =
          m.role === 'tool'
            ? m.edit
              ? m.content
              : actionsKey(tools[i].lines)
            : tools[i].working && s.streaming
              ? [m.content, 'Working…'].filter(Boolean).join('\n')
              : m.content;
        li.hidden = tools[i].hidden;
        const live = s.streaming && i === s.messages.length - 1;
        const drawn = `${live && m.role === 'assistant' ? 'live ' : ''}${shown}`;
        if (body.dataset.text !== drawn) {
          body.dataset.text = drawn;
          if (m.role === 'tool' && m.edit) renderEdit(body, m.edit);
          else if (m.role === 'tool') {
            renderActions(body, tools[i].lines);
          } else
            renderBody(
              body,
              shown,
              m.role === 'user' ? 'user' : 'assistant',
              live,
              () => {
                const now = assistant.store.getState().messages[i];
                return now?.role === 'assistant' ? writer(now) : null;
              }
            );
        }
      });
      for (const extra of items.slice(s.messages.length)) extra.remove();
      empty.hidden = s.messages.length > 0;
      list.setAttribute('aria-busy', String(s.streaming));
      error.textContent = s.error;
      error.hidden = !s.error;
      send.hidden = s.streaming;
      stop.hidden = !s.streaming;
      clear.disabled = s.streaming || s.messages.length === 0;
      if (s.draft && s.draft !== lastDraft && !input.value)
        input.value = s.draft;
      lastDraft = s.draft;
      showQuick();
      const waiting = proposals.pending().length;
      applyAll.hidden = waiting < 2;
      applyAll.disabled = uiStore.getState().readOnly;
      applyAll.textContent = `Apply all ${waiting} suggested edits`;
      attachment.hidden = !s.attachment;
      attachmentLabel.textContent = s.attachment
        ? `Asking about ${excerptLabel(s.attachment)}; they are sent with your question.`
        : '';
      if (stay) scroll.scrollTop = scroll.scrollHeight;
    };
    showSelection(editorBridge.getState());
    editorBridge.addEventListener('change', ((
      e: CustomEvent<EditorBridgeState>
    ) => showSelection(e.detail)) as EventListener);
    uiStore.addEventListener('change', () =>
      showSelection(editorBridge.getState())
    );
    render(assistant.store.getState());
    showReview();
    assistant.store.addEventListener('change', showReview);
    // It changes with each key typed in the document: once in a while will do.
    let linksDue = 0;
    comments.store.addEventListener('change', () => {
      window.clearTimeout(linksDue);
      linksDue = window.setTimeout(
        () => render(assistant.store.getState()),
        200
      );
    });
    assistant.store.addEventListener('change', ((
      e: CustomEvent<AssistantState>
    ) => render(e.detail)) as EventListener);
    // A key added or removed changes nothing shown, but the model name may.
    assistantKeys.addEventListener('change', () => {
      render(assistant.store.getState());
      showReview();
    });
  }
}

if (!customElements.get(AssistantPanelComponent.tagName)) {
  customElements.define(
    AssistantPanelComponent.tagName,
    AssistantPanelComponent
  );
}
