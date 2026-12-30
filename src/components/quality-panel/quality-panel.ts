import { BaseComponent } from '../../core/base-component.ts';
import {
  checkChoices,
  chooseCheck,
  fixCertain,
  modelChecks,
  qualityStore,
} from '../../quality/quality-service.ts';
import type { QualityState } from '../../quality/quality-service.ts';
import { extensions } from '../../extensions/extensions-service.ts';
import type { ModelChecksState } from '../../quality/model-checks.ts';
import { LIGHT_LABELS, countFindings } from '../../quality/readiness.ts';
import type { Finding, SectionReadiness } from '../../quality/readiness.ts';
import { styleStore } from '../../store/style-store.ts';
import { requestEdits, requestReveal } from '../../store/editor-bridge.ts';
import template from './quality-panel.html?raw';
import style from './quality-panel.css?raw';

/** Findings listed for one section, at most. */
const SHOWN = 50;

const KIND_LABELS: Record<Finding['kind'], string> = {
  error: 'Error',
  warning: 'Warning',
  comment: 'Comment',
  change: 'Change',
  suggestion: 'Suggestion',
};

/**
 * Readiness (ADR 0050), in the Comments view: a light for each section,
 * what holds it back, the fixes that are certain, and the model checks.
 */
export class QualityPanelComponent extends BaseComponent {
  static tagName = 'quality-panel';

  constructor() {
    super(template, style);
  }

  init() {
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const list = $<HTMLElement>('.quality-sections');
    const sectionTpl = $<HTMLTemplateElement>('.section-template');
    const findingTpl = $<HTMLTemplateElement>('.finding-template');
    const fix = $<HTMLButtonElement>('.fix-certain');
    const check = $<HTMLButtonElement>('.model-check');

    fix.addEventListener('click', () => void fixCertain());
    // Extensions' commands that belong with the checks (ADR 0069).
    const showCommands = () =>
      $('.extension-commands').replaceChildren(
        ...extensions.active().flatMap((m) =>
          m.commands
            .filter((c) => c.panel === 'checks')
            .map((c) => {
              const button = document.createElement('button');
              button.type = 'button';
              button.className = 'quality-button';
              button.textContent = c.title;
              button.title = c.about;
              button.addEventListener('click', async () =>
                qualityStore.setState({
                  status: await extensions.command(m.id, c.id),
                })
              );
              return button;
            })
        )
      );
    showCommands();
    extensions.store.addEventListener('change', showCommands);
    check.addEventListener('click', () => {
      if (modelChecks.store.getState().running) modelChecks.stop();
      else void modelChecks.run();
    });

    // The house style's check comes and goes with its guidance.
    const choiceTpl = $<HTMLTemplateElement>('.choice-template');
    const showChoices = () =>
      $('.check-list').replaceChildren(
        ...checkChoices().map(({ id, name, about, on }) => {
          const li = choiceTpl.content.firstElementChild!.cloneNode(
            true
          ) as HTMLElement;
          const box = li.querySelector('input')!;
          box.checked = on;
          box.addEventListener('change', () => chooseCheck(id, box.checked));
          li.querySelector('.choice-name')!.textContent = name;
          li.querySelector('.choice-about')!.textContent = about;
          return li;
        })
      );
    showChoices();
    styleStore.addEventListener('change', showChoices);

    const renderFinding = (f: Finding) => {
      const li = findingTpl.content.firstElementChild!.cloneNode(
        true
      ) as HTMLElement;
      li.querySelector('.finding-kind')!.textContent =
        `${KIND_LABELS[f.kind]}:`;
      li.querySelector('.finding-message')!.textContent = f.message;
      li.querySelector('.finding-evidence')!.textContent = f.evidence
        .replace(/\s+/g, ' ')
        .slice(0, 100);
      li.querySelector<HTMLElement>('.finding-reveal')!.addEventListener(
        'click',
        () => requestReveal(f.range)
      );
      if (f.fix) {
        const { title, edits } = f.fix;
        const button = li.querySelector<HTMLButtonElement>('.finding-fix')!;
        button.hidden = false;
        button.textContent = 'Fix';
        button.title = title;
        button.setAttribute('aria-label', `Fix: ${title}`);
        button.addEventListener('click', () =>
          requestEdits(edits.map((e) => ({ ...e.range, text: e.text })))
        );
      }
      return li;
    };

    const fill = (details: HTMLDetailsElement, s: SectionReadiness) => {
      details
        .querySelector('.findings')!
        .replaceChildren(...s.findings.slice(0, SHOWN).map(renderFinding));
      const more = details.querySelector<HTMLElement>('.more')!;
      more.hidden = s.findings.length <= SHOWN;
      more.textContent = `And ${s.findings.length - SHOWN} more.`;
    };

    const show = ({ sections, certain, status }: QualityState) => {
      $<HTMLElement>('.quality-empty').hidden = !!sections;
      $('.fix-status').textContent = status;
      fix.hidden = !certain;
      fix.textContent = `Fix ${certain} simple ${certain === 1 ? 'problem' : 'problems'}`;
      // Opened sections stay open while their findings change.
      const open = new Set(
        [...list.querySelectorAll<HTMLDetailsElement>('details[open]')].map(
          (d) => d.dataset.section
        )
      );
      list.replaceChildren(
        ...(sections ?? []).map((s, i) => {
          const details = sectionTpl.content.firstElementChild!.cloneNode(
            true
          ) as HTMLDetailsElement;
          details.dataset.section = `${i} ${s.title}`;
          details.classList.add(s.light);
          details.querySelector('.section-name')!.textContent = s.title;
          details.querySelector('.section-light')!.textContent =
            LIGHT_LABELS[s.light];
          details.querySelector('.section-count')!.textContent = countFindings(
            s.findings
          );
          // Listed only when opened: a long document has hundreds.
          details.addEventListener('toggle', () => {
            if (details.open) fill(details, s);
          });
          if (open.has(details.dataset.section)) {
            fill(details, s);
            details.open = true;
          }
          return details;
        })
      );
    };
    show(qualityStore.getState());
    qualityStore.addEventListener('change', ((e: CustomEvent<QualityState>) =>
      show(e.detail)) as EventListener);

    const showChecks = ({ running, status }: ModelChecksState) => {
      check.textContent = running ? 'Stop checking' : 'Check the writing';
      $('.model-status').textContent = status;
    };
    showChecks(modelChecks.store.getState());
    modelChecks.store.addEventListener('change', ((
      e: CustomEvent<ModelChecksState>
    ) => showChecks(e.detail)) as EventListener);
  }
}

if (!customElements.get(QualityPanelComponent.tagName)) {
  customElements.define(QualityPanelComponent.tagName, QualityPanelComponent);
}
