import { BaseComponent } from '../../core/base-component.ts';
import { comments } from '../../comments/comments-service.ts';
import type { CommentsState } from '../../comments/comments-controller.ts';
import type { Thread } from '../../comments/threads.ts';
import { authorLabel, isOnChange } from '../../comments/threads.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import { shareStore } from '../../store/share-store.ts';
import type { ShareState } from '../../store/share-store.ts';
import { createShareLink, importReply } from '../../share/share-service.ts';
import { readFragment } from '../../share/share-link.ts';
import { hosted } from '../../policy/policy-service.ts';
import { citationChecks } from '../../assistant/citation-check-service.ts';
import type { CitationCheckState } from '../../assistant/review/citation-checks.ts';
import { threadWork } from '../../assistant/threads/thread-work-service.ts';
import { changes } from '../../changes/changes-service.ts';
import type { ChangesState } from '../../changes/changes-controller.ts';
import { groupChanges } from '../../changes/changes.ts';
import { REVIEW_DOCKS, parseReviewDock } from '../../comments/review-place.ts';
import { showChangeCards } from '../change-card/change-card.ts';
import '../thread-actions/thread-actions.ts';
import type { ThreadActionsComponent } from '../thread-actions/thread-actions.ts';
import '../paper-reading/paper-reading.ts';
import '../quality-panel/quality-panel.ts';
import '../style-panel/style-panel.ts';
import '../submission-pass/submission-pass.ts';
import { uiStore } from '../../store/ui-store.ts';
import type { UiState } from '../../store/ui-store.ts';
import { originality } from '../../quality/originality/originality-service.ts';
import type { OriginalityState } from '../../quality/originality/originality.ts';
import { scrollLock } from '../../scroll-lock/scroll-lock-service.ts';
import template from './comments-panel.html?raw';
import style from './comments-panel.css?raw';

const short = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > 80 ? `${one.slice(0, 79)}…` : one;
};

/**
 * The Comments view (ADR 0025): the open document's threads, open ones
 * first. Write a comment on the selection, reply, resolve or reopen, and
 * click a quote to select its text in the editor. Text only, never HTML.
 */
export class CommentsPanelComponent extends BaseComponent {
  static tagName = 'comments-panel';

  constructor() {
    super(template, style);
  }

  init() {
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const draft = $<HTMLFormElement>('.comment-draft');
    const draftQuote = $<HTMLElement>('.draft-quote');
    const draftInput = $<HTMLTextAreaElement>('.draft-input');
    const empty = $<HTMLElement>('.comments-empty');
    const list = $<HTMLOListElement>('.comment-threads');
    const threadTpl = $<HTMLTemplateElement>('.thread-template');
    const messageTpl = $<HTMLTemplateElement>('.message-template');

    // Share for feedback (ADR 0031): a link with the document inside it.
    const shareLink = $<HTMLInputElement>('.share-link');
    const shareStatus = $<HTMLElement>('.share-status');
    $('.share-button').addEventListener('click', () => void createShareLink());
    if (hosted !== null) {
      $('.comments-where').textContent = 'with your document';
      // The link itself opens the published app, not the one this is in.
      const reply = $<HTMLInputElement>('.reply-link');
      reply.hidden = false;
      reply.addEventListener('change', () => {
        const at = reply.value.indexOf('#');
        if (at >= 0)
          void importReply(readFragment(reply.value.slice(at).trim()));
        reply.value = '';
      });
    }
    shareLink.addEventListener('focus', () => shareLink.select());
    const showShare = ({ link, status }: ShareState) => {
      shareStatus.textContent = status;
      shareLink.value = link;
      shareLink.hidden = !link;
    };
    showShare(shareStore.getState());
    shareStore.addEventListener('change', ((e: CustomEvent<ShareState>) =>
      showShare(e.detail)) as EventListener);

    // Citations against their sources (ADR 0039).
    const check = $<HTMLButtonElement>('.cite-check-button');
    check.addEventListener('click', () => {
      if (citationChecks.store.getState().running) citationChecks.stop();
      else void citationChecks.run();
    });
    const showCheck = ({ running, status }: CitationCheckState) => {
      check.textContent = running ? 'Stop checking' : 'Check citations';
      $('.cite-check-status').textContent = status;
    };
    showCheck(citationChecks.store.getState());
    citationChecks.store.addEventListener('change', ((
      e: CustomEvent<CitationCheckState>
    ) => showCheck(e.detail)) as EventListener);

    // Words shared with other papers (ADR 0064).
    const compare = $<HTMLButtonElement>('.originality-button');
    compare.addEventListener('click', () => {
      if (originality.store.getState().running) originality.stop();
      else void originality.run();
    });
    const showOriginality = ({ running, status }: OriginalityState) => {
      compare.textContent = running ? 'Stop checking' : 'Check originality';
      $('.originality-status').textContent = status;
    };
    showOriginality(originality.store.getState());
    originality.store.addEventListener('change', ((
      e: CustomEvent<OriginalityState>
    ) => showOriginality(e.detail)) as EventListener);

    // Tracked changes, for when the margin is hidden (ADR 0035).
    const margin = $<HTMLInputElement>('.margin-check');
    margin.addEventListener('change', () =>
      uiStore.setState({ reviewMargin: margin.checked })
    );
    const dock = $<HTMLSelectElement>('.margin-dock');
    for (const d of REVIEW_DOCKS) dock.append(new Option(d.label, d.dock));
    dock.addEventListener('change', () =>
      uiStore.setState({ reviewDock: parseReviewDock(dock.value) })
    );
    const showSwitch = ({ reviewMargin, reviewDock }: UiState) => {
      margin.checked = reviewMargin;
      dock.value = reviewDock;
      dock.hidden = !reviewMargin;
    };
    showSwitch(uiStore.getState());
    uiStore.addEventListener('change', ((e: CustomEvent<UiState>) =>
      showSwitch(e.detail)) as EventListener);
    $('.accept-all').addEventListener('click', () => void changes.acceptAll());
    $('.reject-all').addEventListener('click', () => changes.rejectAll());
    const showChanges = (s: ChangesState) => {
      const groups = groupChanges(s.changes);
      $<HTMLElement>('.changes').hidden = !groups.length;
      $('.changes-title').textContent =
        `${groups.length} tracked ${groups.length === 1 ? 'change' : 'changes'}`;
      showChangeCards($('.change-cards'), groups, s);
    };
    showChanges(changes.store.getState());
    changes.store.addEventListener('change', ((e: CustomEvent<ChangesState>) =>
      showChanges(e.detail)) as EventListener);

    const submitDraft = () => void comments.addDraft(draftInput.value);
    draft.addEventListener('submit', (e) => {
      e.preventDefault();
      submitDraft();
    });
    draftInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        submitDraft();
      }
      if (e.key === 'Escape') comments.cancelDraft();
    });
    $('.draft-cancel').addEventListener('click', () => comments.cancelDraft());

    const renderThread = (t: Thread, focused: boolean) => {
      const li = threadTpl.content.firstElementChild!.cloneNode(
        true
      ) as HTMLElement;
      li.dataset.thread = t.id;
      li.classList.toggle('resolved', t.status === 'resolved');
      li.classList.toggle('focused', focused);
      li.setAttribute(
        'aria-label',
        `Comment on “${short(t.anchor.quote)}”${t.status === 'resolved' ? ', resolved' : ''}`
      );
      const lost = comments.isLost(t);
      const quote = li.querySelector<HTMLButtonElement>('.thread-quote')!;
      quote.textContent = `“${short(t.anchor.quote)}”`;
      quote.title = lost ? t.anchor.quote : 'Select this text in the editor';
      quote.disabled = lost;
      quote.addEventListener('click', () => {
        comments.focus(t.id);
        requestReveal(t.anchor);
      });
      li.querySelector<HTMLElement>('.thread-lost')!.hidden = !lost;
      const messages = li.querySelector('.comment-messages')!;
      for (const m of t.messages) {
        const item = messageTpl.content.firstElementChild!.cloneNode(
          true
        ) as HTMLElement;
        item.classList.add(m.author);
        item.querySelector('.message-author')!.textContent = authorLabel(m);
        item.querySelector('.message-text')!.textContent = m.text;
        messages.append(item);
      }
      const reply = li.querySelector<HTMLFormElement>('.thread-reply')!;
      const input = li.querySelector<HTMLTextAreaElement>('.reply-input')!;
      input.setAttribute('aria-label', 'Reply');
      const send = () => {
        if (!input.value.trim()) return;
        threadWork.reply(t.id, input.value);
      };
      reply.addEventListener('submit', (e) => {
        e.preventDefault();
        send();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          send();
        }
      });
      const resolve = li.querySelector<HTMLButtonElement>('.thread-resolve')!;
      const open = t.status === 'open';
      resolve.textContent = open ? 'Resolve' : 'Reopen';
      resolve.addEventListener(
        'click',
        () => void comments.resolve(t.id, open, 'you')
      );
      return li;
    };

    /** A discussion is on its tracked change's card until that is settled. */
    const listed = ({ threads }: CommentsState) =>
      threads.filter((t) => !isOnChange(t));

    // Approve, Reject and what the assistant is doing (ADR 0083).
    const showWork = (threads: Thread[]) => {
      const actions = list.querySelectorAll<ThreadActionsComponent>(
        '.comment-thread thread-actions'
      );
      threads.forEach((t, i) => actions[i]?.show(t));
    };
    threadWork.store.addEventListener('change', () =>
      showWork(listed(comments.store.getState()))
    );

    let shownDraft: CommentsState['draft'] = null;
    const render = (s: CommentsState) => {
      draft.hidden = !s.draft;
      if (s.draft && s.draft !== shownDraft) {
        draftQuote.textContent = `“${short(s.draft.quote)}”`;
        draftInput.value = '';
        draftInput.focus();
      }
      shownDraft = s.draft;
      const threads = listed(s);
      empty.hidden = threads.length > 0 || !!s.draft;
      // Keep a reply being typed: rebuild, then put its text back.
      const typing = new Map(
        [...list.querySelectorAll<HTMLElement>('.comment-thread')].map((li) => [
          li.dataset.thread!,
          li.querySelector<HTMLTextAreaElement>('.reply-input')!,
        ])
      );
      const active = document.activeElement;
      list.replaceChildren(
        ...threads.map((t) => {
          const li = renderThread(t, t.id === s.focus);
          const old = typing.get(t.id);
          const input = li.querySelector<HTMLTextAreaElement>('.reply-input')!;
          // A reply just sent clears; one still being written stays.
          const sent =
            old && t.messages.at(-1)?.text === old.value.trim() && old.value;
          if (old && !sent) input.value = old.value;
          if (old && old === active && !sent)
            queueMicrotask(() => input.focus());
          return li;
        })
      );
      showWork(threads);
    };
    // Locked scrolling brings the comments on what is in view (ADR 0093).
    scrollLock.store.addEventListener('change', () => {
      const { passage } = scrollLock.store.getState();
      if (!passage || this.contains(document.activeElement)) return;
      const at = listed(comments.store.getState()).findIndex(
        (t) =>
          t.status === 'open' &&
          t.anchor.start < passage.end &&
          t.anchor.end > passage.start
      );
      list.children[at]?.scrollIntoView({ block: 'nearest' });
    });

    render(comments.store.getState());
    comments.store.addEventListener('change', ((
      e: CustomEvent<CommentsState>
    ) => render(e.detail)) as EventListener);
  }
}

if (!customElements.get(CommentsPanelComponent.tagName)) {
  customElements.define(CommentsPanelComponent.tagName, CommentsPanelComponent);
}
