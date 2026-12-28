import { BaseComponent } from '../../core/base-component.ts';
import { askAboutSelection } from '../../assistant/assistant-service.ts';
import { changes } from '../../changes/changes-service.ts';
import { groupChanges } from '../../changes/changes.ts';
import type { ChangeGroup } from '../../changes/changes.ts';
import { comments } from '../../comments/comments-service.ts';
import type { Thread } from '../../comments/threads.ts';
import { submissionPass } from '../../quality/pass/pass-service.ts';
import { AREAS } from '../../quality/pass/plan.ts';
import type { AreaId } from '../../quality/pass/plan.ts';
import { isOf, leftToDo, linesAt } from '../../quality/pass/submission-pass.ts';
import type { PassItem, PassLine } from '../../quality/pass/submission-pass.ts';
import { findParagraph } from '../../assistant/review/paragraphs.ts';
import { documentStore } from '../../store/document-store.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import '../change-card/change-card.ts';
import type { ChangeCardComponent } from '../change-card/change-card.ts';
import template from './submission-pass.html?raw';
import style from './submission-pass.css?raw';

/**
 * The submission pass (ADR 0064), at the top of the Comments view: one
 * instruction, then a line for each area with its changes to accept, reject
 * or ask about, its comments, and what else to look at.
 */
export class SubmissionPassComponent extends BaseComponent {
  static tagName = 'submission-pass';

  constructor() {
    super(template, style);
  }

  init() {
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const instruction = $<HTMLTextAreaElement>('.pass-instruction');
    const run = $<HTMLButtonElement>('.pass-run');
    const list = $<HTMLElement>('.pass-lines');
    const lineTpl = $<HTMLTemplateElement>('.line-template');
    const itemTpl = $<HTMLTemplateElement>('.item-template');
    const clone = (t: HTMLTemplateElement) =>
      t.content.firstElementChild!.cloneNode(true) as HTMLElement;

    $('.pass-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (submissionPass.store.getState().running) submissionPass.stop();
      else void submissionPass.run(instruction.value);
    });

    const item = (text: string, onReveal: () => void) => {
      const li = clone(itemTpl);
      const button = li.querySelector('.item-text')!;
      button.textContent = text;
      button.addEventListener('click', onReveal);
      return li;
    };

    const changeItem = (g: ChangeGroup) => {
      const li = document.createElement('li');
      li.className = 'line-item';
      const card = document.createElement('change-card') as ChangeCardComponent;
      const ask = document.createElement('button');
      ask.type = 'button';
      ask.className = 'pass-button';
      ask.textContent = 'Ask about it';
      ask.addEventListener('click', () =>
        askAboutSelection(
          linesAt(changes.store.getState().source, {
            start: g.changes[0].start,
            end: g.changes.at(-1)!.end,
          })
        )
      );
      li.append(card, ask);
      return {
        li,
        show: () => card.show(g, changes.store.getState().source, false),
      };
    };

    const threadItem = (t: Thread) =>
      item(t.messages[0].text, () => {
        requestReveal(t.anchor);
        comments.focus(t.id);
      });

    const otherItem = (area: AreaId, i: PassItem) => {
      const li = item(i.text, () => {
        if (!i.range || !i.quote) return;
        // The text may have moved since.
        const { source } = documentStore.getState();
        const at = findParagraph(source, i.quote, i.range.start);
        if (at) requestReveal(at);
      });
      if (i.action) {
        const { label, run: act } = i.action;
        const button = li.querySelector<HTMLButtonElement>('.item-action')!;
        button.hidden = false;
        button.textContent = label;
        button.addEventListener('click', () => {
          void Promise.resolve(act()).then((done) => {
            if (done) submissionPass.settled(area, i);
            else button.textContent = 'It has changed since: run it again';
          });
        });
      }
      return li;
    };

    const count = (n: number, one: string) =>
      n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : [];

    const renderLine = (
      line: PassLine,
      groups: ChangeGroup[],
      threads: Thread[],
      open: boolean
    ) => {
      const { area, summary, items = [], state } = line;
      const li = clone(lineTpl);
      li.dataset.area = area;
      li.dataset.state = state;
      li.querySelector('.line-name')!.textContent = AREAS[area].name;
      li.querySelector('.line-summary')!.textContent = summary;
      li.querySelector('.line-count')!.textContent =
        state === 'waiting' || state === 'running'
          ? ''
          : [
              ...count(groups.length, 'change'),
              ...count(threads.length, 'comment'),
              ...(items.length ? [`${items.length} to look at`] : []),
            ].join(', ') ||
            (state === 'done' ? 'Nothing to do' : 'Not checked');
      const actions = li.querySelector<HTMLElement>('.line-actions')!;
      actions.hidden = !groups.length;
      actions
        .querySelector('.accept-all')!
        .addEventListener('click', async () => {
          for (const g of groups) await changes.accept(g.id);
        });
      actions.querySelector('.reject-all')!.addEventListener('click', () => {
        for (const g of groups) changes.reject(g.id);
      });
      const cards = groups.map(changeItem);
      li.querySelector('.line-items')!.append(
        ...cards.map((c) => c.li),
        ...threads.map(threadItem),
        ...items.map((i) => otherItem(area, i))
      );
      li.querySelector('details')!.open = open;
      return { li, cards };
    };

    const show = () => {
      const { running, understood, lines } = submissionPass.store.getState();
      run.textContent = running ? 'Stop' : 'Check it all';
      $('.pass-understood').textContent = understood;
      const opened = new Set(
        [...list.querySelectorAll<HTMLElement>('.pass-line')]
          .filter((l) => l.querySelector('details')!.open)
          .map((l) => l.dataset.area)
      );
      const groups = groupChanges(changes.store.getState().changes);
      const threads = comments.store
        .getState()
        .threads.filter(
          (t) => t.status === 'open' && t.openedBy === 'assistant'
        );
      const rendered = lines.map((line) =>
        renderLine(
          line,
          groups.filter((g) => isOf(line.area, g.note)),
          threads.filter((t) => isOf(line.area, t.messages[0].text)),
          opened.has(line.area)
        )
      );
      list.replaceChildren(...rendered.map((r) => r.li));
      // A card's template is there once it is in the page.
      for (const { cards } of rendered) for (const c of cards) c.show();
      const mine = (text: string | undefined) =>
        lines.some((l) => isOf(l.area, text));
      $('.pass-left').textContent =
        running || !lines.length
          ? ''
          : leftToDo(
              lines,
              groups.filter((g) => mine(g.note)).length,
              threads.filter((t) => mine(t.messages[0].text)).length
            );
    };
    show();
    // Typing changes these stores too: nothing to draw until a pass has run.
    let due = false;
    const showSoon = () => {
      if (due || !submissionPass.store.getState().lines.length) return;
      due = true;
      requestAnimationFrame(() => {
        due = false;
        show();
      });
    };
    submissionPass.store.addEventListener('change', show);
    changes.store.addEventListener('change', showSoon);
    comments.store.addEventListener('change', showSoon);
  }
}

if (!customElements.get(SubmissionPassComponent.tagName)) {
  customElements.define(
    SubmissionPassComponent.tagName,
    SubmissionPassComponent
  );
}
