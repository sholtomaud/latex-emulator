import { BaseComponent } from '../../core/base-component.ts';
import '../latex-preview/latex-preview.ts';
import { documentStore } from '../../store/document-store.ts';
import { bibStore } from '../../store/bib-store.ts';
import {
  decodeShare,
  encodeReply,
  readFragment,
} from '../../share/share-link.ts';
import type { ReviewComment, SharedDocument } from '../../share/share-link.ts';
import { replyLink, replyMessage, reviewQuote } from '../../share/review.ts';
import { readPref, writePref } from '../../util/browser-prefs.ts';
import template from './review-page.html?raw';
import style from './review-page.css?raw';

/** Comments wait in the tab (a reload keeps them) until they are sent. */
const draftsKey = (id: string) => `review-comments:${id}`;

function loadDrafts(id: string): ReviewComment[] {
  try {
    const v: unknown = JSON.parse(
      sessionStorage.getItem(draftsKey(id)) ?? '[]'
    );
    return Array.isArray(v)
      ? v.filter(
          (c): c is ReviewComment =>
            typeof c?.quote === 'string' &&
            typeof c?.text === 'string' &&
            Number.isInteger(c?.occurrence)
        )
      : [];
  } catch {
    return [];
  }
}

/**
 * The reviewer's page (ADR 0031), opened from a share link: the document
 * from the link's #fragment in the same preview the author sees, read-only.
 * Select text in it to comment; "Send comments back" makes a link for the
 * author. No workspace, no storage of documents, no editor.
 */
export class ReviewPageComponent extends BaseComponent {
  static tagName = 'review-page';

  constructor() {
    super(template, style);
  }

  init() {
    void this.start();
  }

  async start() {
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const doc = await decodeShare(readFragment(location.hash));
    if (!doc) {
      const error = $<HTMLElement>('.review-error');
      error.textContent =
        'This review link is damaged or incomplete. Ask the author to send it again.';
      error.hidden = false;
      $<HTMLElement>('.review-panes').hidden = true;
      return;
    }
    $('.review-doc').textContent = doc.name;
    document.title = `Review: ${doc.name}`;
    bibStore.setState({ sources: doc.bib });
    documentStore.setState({ source: doc.source });
    this.comments(doc);
  }

  comments(doc: SharedDocument) {
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const nameInput = $<HTMLInputElement>('.review-name-input');
    nameInput.value = readPref('reviewer-name') ?? '';
    nameInput.addEventListener('change', () =>
      writePref('reviewer-name', nameInput.value.trim())
    );

    let list = loadDrafts(doc.id);
    const listEl = $<HTMLOListElement>('.review-comments');
    const tpl = $<HTMLTemplateElement>('.comment-template');
    const linkInput = $<HTMLInputElement>('.reply-link');
    const sendStatus = $<HTMLElement>('.send-status');
    const sendButton = $<HTMLButtonElement>('.send-button');
    const save = () => {
      sessionStorage.setItem(draftsKey(doc.id), JSON.stringify(list));
      // A sent link no longer holds every comment.
      linkInput.hidden = true;
      sendStatus.textContent = '';
      render();
    };
    const render = () => {
      sendButton.disabled = list.length === 0;
      listEl.replaceChildren(
        ...list.map((c, i) => {
          const li = tpl.content.firstElementChild!.cloneNode(
            true
          ) as HTMLElement;
          li.querySelector('.review-quote')!.textContent = `“${c.quote}”`;
          li.querySelector('.review-text')!.textContent = c.text;
          li.querySelector('.remove')!.addEventListener('click', () => {
            list = list.filter((_, j) => j !== i);
            save();
          });
          return li;
        })
      );
    };
    render();

    // Selecting text in the preview starts a comment on it.
    const draft = $<HTMLFormElement>('.review-draft');
    const draftQuote = $<HTMLElement>('.draft-quote');
    const input = $<HTMLTextAreaElement>('.review-draft .review-input');
    let pending: { quote: string; occurrence: number } | null = null;
    const frame = $<HTMLIFrameElement>('latex-preview iframe');
    const watch = () => {
      const frameDoc = frame.contentDocument;
      if (!frameDoc) return;
      frameDoc.addEventListener('selectionchange', () => {
        const sel = frameDoc.getSelection();
        const page = frameDoc.body;
        if (!sel || sel.isCollapsed || !sel.rangeCount) return;
        const range = sel.getRangeAt(0);
        const before = frameDoc.createRange();
        before.selectNodeContents(page);
        before.setEnd(range.startContainer, range.startOffset);
        const found = reviewQuote(before.toString(), sel.toString());
        if (!found) return;
        pending = found;
        draftQuote.textContent = `“${found.quote}”`;
        draft.hidden = false;
      });
    };
    if (
      frame.contentDocument?.readyState === 'complete' &&
      frame.contentDocument.compatMode === 'CSS1Compat'
    )
      watch();
    else frame.addEventListener('load', watch, { once: true });

    const add = () => {
      if (!pending || !input.value.trim()) return;
      list = [...list, { ...pending, text: input.value.trim() }];
      pending = null;
      input.value = '';
      draft.hidden = true;
      frame.contentDocument?.getSelection()?.removeAllRanges();
      save();
    };
    draft.addEventListener('submit', (e) => {
      e.preventDefault();
      add();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        add();
      }
    });

    linkInput.addEventListener('focus', () => linkInput.select());
    sendButton.addEventListener('click', async () => {
      const reviewer = nameInput.value.trim();
      writePref('reviewer-name', reviewer);
      const fragment = await encodeReply({
        id: doc.id,
        name: doc.name,
        reviewer,
        comments: list,
      });
      const link = replyLink(
        location.origin,
        window.BOBA_BASE_URL || '/',
        fragment
      );
      let copied = false;
      try {
        await navigator.clipboard.writeText(link);
        copied = true;
      } catch {
        // No clipboard permission: the link is shown to copy by hand.
      }
      linkInput.value = link;
      linkInput.hidden = false;
      sendStatus.textContent = replyMessage(list.length, copied);
    });
  }
}

if (!customElements.get(ReviewPageComponent.tagName)) {
  customElements.define(ReviewPageComponent.tagName, ReviewPageComponent);
}
