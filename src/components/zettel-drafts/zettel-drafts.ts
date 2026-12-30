import { assistant } from '../../assistant/assistant-service.ts';
import { BaseComponent } from '../../core/base-component.ts';
import type { BackfillState, Sample } from '../../zettels/backfill.ts';
import {
  backfill,
  localModel,
  runBackfill,
} from '../../zettels/backfill-service.ts';
import template from './zettel-drafts.html?raw';
import style from './zettel-drafts.css?raw';

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** What the job is at, in words. */
function status(s: BackfillState): string {
  const did = [
    `${count(s.checked, 'work')} looked at`,
    `${count(s.made, 'draft')} in the inbox`,
    s.empty ? `${s.empty} with nothing to read` : '',
    s.failed ? `${s.failed} failed` : '',
  ]
    .filter(Boolean)
    .join(', ');
  switch (s.phase) {
    case 'idle':
      return s.message;
    case 'planning':
      return 'Reading your library…';
    case 'planned':
      return [
        `${count(s.works, 'work')} in your library, ${s.todo} not drafted yet.`,
        s.todo
          ? `The model would be asked up to ${count(s.todo, 'time')}, for up to 3 drafts each. Works without an abstract, marks or notes are passed over.`
          : '',
      ]
        .filter(Boolean)
        .join(' ');
    case 'running':
      return s.samples.length || !s.checked
        ? 'Asking the model…'
        : `${did}. ${s.todo} to go. Keep this tab open.`;
    case 'stopped':
      return [s.message, s.checked ? `Stopped: ${did}.` : 'Stopped.']
        .filter(Boolean)
        .join(' ');
    case 'finished':
      return `Finished: ${did}.`;
  }
}

/** Draft zettels for the whole library with the local model (ADR 0070 §6). */
export class ZettelDraftsComponent extends BaseComponent {
  static tagName = 'zettel-drafts';

  constructor() {
    super(template, style);
  }

  init() {
    const click = (name: string, run: () => void) =>
      this.querySelector(`.drafts-${name}`)!.addEventListener('click', run);
    click('plan', () => void backfill.plan());
    click('try', () => void backfill.attempt());
    click('start', () => void this.start());
    click('stop', () => backfill.stop());
    const about = () =>
      (this.querySelector('.drafts-about')!.textContent =
        `Reads the abstract, your marks and your notes on each work, with ${localModel()}, on this computer. Drafts wait in the inbox, tagged zk/llm. Another server or model: Assistant setup.`);
    about();
    assistant.store.addEventListener('change', about);
    backfill.store.addEventListener('change', () => this.show());
    this.show();
  }

  async start() {
    if (!(await runBackfill()))
      this.querySelector('.drafts-status')!.textContent =
        'Another tab is drafting already.';
  }

  show() {
    const s = backfill.store.getState();
    this.querySelector('.drafts-status')!.textContent = status(s);
    const button = (name: string, shown: boolean) => {
      const b = this.querySelector<HTMLButtonElement>(`.drafts-${name}`)!;
      b.hidden = !shown;
      return b;
    };
    const busy = s.phase === 'running' || s.phase === 'planning';
    button('plan', !busy);
    button('try', s.phase === 'planned' && s.todo > 0);
    button(
      'start',
      (s.phase === 'planned' || s.phase === 'stopped') && s.todo > 0
    ).textContent = `Draft for ${count(s.todo, 'work')}`;
    button('stop', s.phase === 'running');
    this.querySelector('.drafts-samples')!.replaceChildren(
      ...s.samples.map((x) => this.sample(x))
    );
  }

  clone(name: string): HTMLElement {
    return this.querySelector<HTMLTemplateElement>(
      `.${name}-template`
    )!.content.firstElementChild!.cloneNode(true) as HTMLElement;
  }

  sample({ work, drafts, problem }: Sample) {
    const li = this.clone('sample');
    li.querySelector('.sample-work')!.textContent = work;
    li.querySelector('.sample-none')!.textContent =
      problem || (drafts.length ? '' : 'Nothing worth a note.');
    li.querySelector('ul')!.append(
      ...drafts.map((d) => {
        const el = this.clone('draft');
        el.querySelector('.draft-title')!.textContent = d.title;
        el.querySelector('.draft-body')!.textContent = d.body;
        el.querySelector('.draft-quote')!.textContent = `From: “${d.quote}”`;
        return el;
      })
    );
    return li;
  }
}

if (!customElements.get(ZettelDraftsComponent.tagName)) {
  customElements.define(ZettelDraftsComponent.tagName, ZettelDraftsComponent);
}
