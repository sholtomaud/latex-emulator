import { BaseComponent } from '../../core/base-component.ts';
import type { Range } from '../../latex/source.ts';
import {
  CLAIM_KINDS,
  CLAIM_SUPPORT,
  claimList,
} from '../../quality/checks/claims.ts';
import { reverseOutline } from '../../quality/checks/flow.ts';
import { argumentSteps } from '../../quality/checks/argument.ts';
import { modelChecks } from '../../quality/quality-service.ts';
import { documentStore } from '../../store/document-store.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import { debounce } from '../../util/debounce.ts';
import template from './paper-reading.html?raw';
import style from './paper-reading.css?raw';

/**
 * What the model checks read in the document (ADR 0063), in the Comments
 * view: every claim, with its kind and what it rests on, the reverse
 * outline, and the steps of the argument. Only what is still in the text is shown.
 */
export class PaperReadingComponent extends BaseComponent {
  static tagName = 'paper-reading';

  constructor() {
    super(template, style);
  }

  init() {
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const section = $<HTMLElement>('.reading');
    const claims = $<HTMLDetailsElement>('.claims');
    const outline = $<HTMLDetailsElement>('.outline');
    const outlineTpl = $<HTMLTemplateElement>('.outline-template');
    const itemTpl = $<HTMLTemplateElement>('.item-template');
    const only = $<HTMLInputElement>('.unsupported-only');

    const item = (text: string, about: string, range: Range) => {
      const li = itemTpl.content.firstElementChild!.cloneNode(
        true
      ) as HTMLElement;
      li.querySelector('.reading-text')!.textContent = text.replace(
        /\s+/g,
        ' '
      );
      li.querySelector('.reading-about')!.textContent = about;
      li.querySelector('.reading-reveal')!.addEventListener('click', () =>
        requestReveal(range)
      );
      return li;
    };

    const showClaims = () => {
      const { readings } = modelChecks.store.getState();
      const list = claimList(documentStore.getState().source, readings);
      const bare = list.filter((c) => c.support === 'none');
      claims.hidden = !list.length;
      claims.querySelector('summary')!.textContent =
        `Claims: ${list.length}, ${bare.length} with no support`;
      claims.querySelector('.reading-list')!.replaceChildren(
        ...(only.checked ? bare : list).map((c) => {
          const li = item(
            c.quote,
            `${CLAIM_KINDS[c.kind]}, ${CLAIM_SUPPORT[c.support]}`,
            { start: c.start, end: c.end }
          );
          li.classList.toggle('unsupported', c.support === 'none');
          return li;
        })
      );
    };

    const showOutline = () => {
      const { readings } = modelChecks.store.getState();
      const parts = reverseOutline(documentStore.getState().source, readings);
      outline.hidden = !parts.length;
      $('.outline-parts').replaceChildren(
        ...parts.map(({ title, lines }) => {
          const part = outlineTpl.content.firstElementChild!.cloneNode(
            true
          ) as HTMLElement;
          part.querySelector('.outline-title')!.textContent = title;
          part
            .querySelector('.reading-list')!
            .replaceChildren(
              ...lines.map((l) =>
                item(
                  l.point,
                  l.defines.length ? `Defines ${l.defines.join(', ')}` : '',
                  { start: l.start, end: l.end }
                )
              )
            );
          return part;
        })
      );
    };

    const argument = $<HTMLDetailsElement>('.argument');
    const showArgument = () => {
      const { readings } = modelChecks.store.getState();
      const steps = argumentSteps(documentStore.getState().source, readings);
      const circles = steps.filter((s) => s.circular).length;
      argument.hidden = !steps.length;
      argument.querySelector('summary')!.textContent =
        `Argument: ${steps.length} ${steps.length === 1 ? 'conclusion' : 'conclusions'}${circles ? `, ${circles} circular` : ''}`;
      const oneLine = (list: string[]) =>
        list.map((s) => s.replace(/\s+/g, ' ')).join(' · ');
      argument.querySelector('.reading-list')!.replaceChildren(
        ...steps.map((s) => {
          const about = [
            s.circular && 'Circular: its reasons rest on itself.',
            s.premises.length && `Because: ${oneLine(s.premises)}`,
            s.assumes.length && `Takes for granted: ${oneLine(s.assumes)}`,
          ];
          const li = item(s.conclusion, about.filter(Boolean).join('\n'), s);
          li.classList.toggle('unsupported', s.circular);
          return li;
        })
      );
    };

    const show = () => {
      showClaims();
      showOutline();
      showArgument();
      section.hidden = claims.hidden && outline.hidden && argument.hidden;
    };
    show();
    only.addEventListener('change', show);
    modelChecks.store.addEventListener('change', show);
    documentStore.addEventListener('change', debounce(show, 300));
  }
}

if (!customElements.get(PaperReadingComponent.tagName)) {
  customElements.define(PaperReadingComponent.tagName, PaperReadingComponent);
}
