import { BaseComponent } from '../../core/base-component.ts';
import type { DictationState } from '../../dictation/controller.ts';
import { dictation } from '../../dictation/dictation-service.ts';
import { percent } from '../../dictation/model.ts';
import { withKeys } from '../../palette/palette-service.ts';
import template from './dictation-button.html?raw';
import style from './dictation-button.css?raw';

/** Start and stop dictating (#242); the share done while the model downloads. */
export class DictationButtonComponent extends BaseComponent {
  static tagName = 'dictation-button';

  constructor() {
    super(template, style);
  }

  init() {
    const button = this.querySelector('button')!;
    const share = this.querySelector('.dictate-percent')!;
    button.addEventListener('click', () => void dictation.toggle());
    const show = ({ phase, done, total }: DictationState) => {
      this.hidden = phase === 'off';
      const on = phase === 'starting' || phase === 'listening';
      button.setAttribute('aria-pressed', String(on));
      share.textContent =
        phase === 'downloading' ? `${percent(done, total)}%` : '';
      button.title = withKeys(
        phase === 'missing'
          ? 'Download the speech model, to dictate'
          : phase === 'downloading'
            ? 'The speech model is downloading'
            : on
              ? 'Stop dictating'
              : 'Dictate at the cursor',
        'ext:dictation/toggle'
      );
    };
    show(dictation.store.getState());
    dictation.store.addEventListener('change', ((
      e: CustomEvent<DictationState>
    ) => show(e.detail)) as EventListener);
  }
}

if (!customElements.get(DictationButtonComponent.tagName)) {
  customElements.define(
    DictationButtonComponent.tagName,
    DictationButtonComponent
  );
}
