import { BaseComponent } from '../../core/base-component.ts';
import { SPELLING } from '../../latex/analyze.ts';
import { LINT_RULES } from '../../latex/lint/lint.ts';
import { NO_STYLE, levelOf } from '../../latex/lint/style.ts';
import type { StyleProfile } from '../../latex/lint/style.ts';
import { styles } from '../../quality/style-service.ts';
import {
  bannedText,
  parseBanned,
  parseLines,
  parseList,
} from '../../quality/styles.ts';
import type { StylesState } from '../../quality/styles.ts';
import { downloadText } from '../../util/download.ts';
import template from './style-panel.html?raw';
import style from './style-panel.css?raw';

const RULES = [
  { code: SPELLING, description: 'Check spelling (US and British English).' },
  ...LINT_RULES.map((r) => r.meta),
];

/**
 * House style (ADR 0071), in the Comments view: choose, import, write and
 * export style profiles, and switch checks on and off for this document.
 */
export class StylePanelComponent extends BaseComponent {
  static tagName = 'style-panel';

  constructor() {
    super(template, style);
  }

  init() {
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const choice = $<HTMLSelectElement>('.style-choice');
    const form = $<HTMLFormElement>('.style-form');
    const file = $<HTMLInputElement>('.style-file');
    const edit = $<HTMLButtonElement>('.style-edit');
    const field = (name: string) =>
      form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;

    const rule = $<HTMLTemplateElement>('.rule-template');
    const boxes = RULES.map(({ code, description }) => {
      const label = rule.content.firstElementChild!.cloneNode(
        true
      ) as HTMLElement;
      const box = label.querySelector('input')!;
      label.querySelector('span')!.textContent = description;
      label.title = code;
      box.addEventListener(
        'change',
        () => void styles.switch(code, box.checked)
      );
      $('.style-rules').append(label);
      return { code, box };
    });

    choice.addEventListener(
      'change',
      () => void styles.choose(choice.value || null)
    );
    $('.style-import').addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      const [chosen] = file.files ?? [];
      file.value = '';
      if (chosen) void chosen.text().then((t) => styles.import(t));
    });
    $('.style-export').addEventListener('click', () => {
      const made = styles.export();
      if (made) downloadText(made.name, made.contents, 'application/json');
    });
    $('.style-delete').addEventListener('click', () => void styles.remove());

    edit.addEventListener('click', () => {
      const p = styles.store.getState().profile ?? NO_STYLE;
      field('name').value = p.name;
      field('banned').value = bannedText(p.banned);
      field('sections').value = p.sections.join('\n');
      field('sentenceWords').value = `${p.sentenceWords ?? ''}`;
      field('emDashes').value = `${p.emDashes ?? ''}`;
      field('bibliographyStyles').value = p.bibliographyStyles.join(', ');
      field('documentClass').value = p.documentClass;
      field('classOptions').value = p.classOptions.join(', ');
      field('guidance').value = p.guidance;
      form.hidden = false;
      field('name').focus();
    });
    $('.style-cancel').addEventListener('click', () => (form.hidden = true));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const number = (name: string) =>
        field(name).value.trim() ? Number(field(name).value) : null;
      const profile: StyleProfile = {
        name: field('name').value,
        rules: styles.store.getState().profile?.rules ?? {},
        banned: parseBanned(field('banned').value),
        sections: parseLines(field('sections').value),
        sentenceWords: number('sentenceWords'),
        emDashes: number('emDashes'),
        bibliographyStyles: parseList(field('bibliographyStyles').value),
        documentClass: field('documentClass').value,
        classOptions: parseList(field('classOptions').value),
        guidance: field('guidance').value,
      };
      void styles.save(profile).then(() => (form.hidden = true));
    });

    let documentId: string | null = null;
    const show = (s: StylesState) => {
      if (s.documentId !== documentId) form.hidden = true;
      documentId = s.documentId;
      $('.style-name').textContent = s.profile?.name ?? 'none';
      $('.style-status').textContent = s.status;
      choice.replaceChildren(
        new Option('None', ''),
        ...s.profiles.map((p) => new Option(p.name, p.name))
      );
      choice.value = s.profile?.name ?? '';
      edit.textContent = s.profile ? 'Edit' : 'New style';
      $<HTMLButtonElement>('.style-export').hidden = !s.profile;
      $<HTMLButtonElement>('.style-delete').hidden = !s.profile;
      const now = styles.style() ?? NO_STYLE;
      for (const { code, box } of boxes)
        box.checked = levelOf(now, code) !== 'off';
    };
    show(styles.store.getState());
    styles.store.addEventListener('change', ((e: CustomEvent<StylesState>) =>
      show(e.detail)) as EventListener);
  }
}

if (!customElements.get(StylePanelComponent.tagName)) {
  customElements.define(StylePanelComponent.tagName, StylePanelComponent);
}
