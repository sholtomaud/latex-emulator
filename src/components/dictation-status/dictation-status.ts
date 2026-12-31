import { BaseComponent } from '../../core/base-component.ts';
import type { DictationState } from '../../dictation/controller.ts';
import { dictation } from '../../dictation/dictation-service.ts';
import { percent, progressWords } from '../../dictation/model.ts';
import { withKeys } from '../../palette/palette-service.ts';
import template from './dictation-status.html?raw';
import style from './dictation-status.css?raw';

/**
 * How dictation is doing (#242): the model's download, what is being heard,
 * what went wrong. As the strip under the editor it shows only when there is
 * something to say; in the Extensions view it is always there.
 */
export class DictationStatusComponent extends BaseComponent {
  static tagName = 'dictation-status';
  private listening = new AbortController();

  constructor() {
    super(template, style);
  }

  init() {
    const $ = <T extends HTMLElement>(s: string) => this.querySelector<T>(s)!;
    const strip = this.classList.contains('dictation-strip');
    const says = $('.dictation-says');
    // The strip speaks for both, and not at every percent.
    if (strip) says.setAttribute('role', 'status');
    const progress = $<HTMLProgressElement>('.dictation-progress');
    const act = $<HTMLButtonElement>('.dictation-act');
    act.addEventListener('click', () => {
      const { phase } = dictation.store.getState();
      if (phase === 'downloading') dictation.cancelDownload();
      else void dictation.toggle();
    });

    const show = (s: DictationState) => {
      const { phase, problem, done, total } = s;
      const downloading = phase === 'downloading';
      const quiet = phase === 'ready' || phase === 'missing';
      if (strip) this.hidden = phase === 'off' || (quiet && !problem);
      const words = {
        off: '',
        missing: 'Dictation needs its speech model (36 MB).',
        downloading: 'Downloading the speech model:',
        ready: `Ready. ${withKeys('Press the microphone above', 'ext:dictation/toggle')} and speak.`,
        starting: 'Starting…',
        listening: 'Listening:',
        finishing: 'Writing the last of it…',
      }[phase];
      const text = (quiet && problem) || words;
      if (says.textContent !== text) says.textContent = text;
      $('.dictation-share').textContent = downloading
        ? total
          ? progressWords(done, total)
          : '0%'
        : '';
      $('.dictation-partial').textContent = s.partial;
      progress.hidden = !downloading;
      progress.value = percent(done, total);
      const label = downloading
        ? 'Cancel'
        : phase === 'missing'
          ? problem
            ? 'Try again'
            : 'Download'
          : phase === 'listening'
            ? 'Stop'
            : '';
      act.hidden = !label;
      if (act.textContent !== label) act.textContent = label;
    };
    show(dictation.store.getState());
    // The Extensions view draws its list anew, and with it this.
    dictation.store.addEventListener(
      'change',
      ((e: CustomEvent<DictationState>) => show(e.detail)) as EventListener,
      { signal: this.listening.signal }
    );
  }

  disconnectedCallback() {
    this.listening.abort();
  }
}

if (!customElements.get(DictationStatusComponent.tagName)) {
  customElements.define(
    DictationStatusComponent.tagName,
    DictationStatusComponent
  );
}
