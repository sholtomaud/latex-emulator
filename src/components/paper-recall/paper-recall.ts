import { BaseComponent } from '../../core/base-component.ts';
import type { IndexState } from '../../literature/recall/paper-index.ts';
import type { Recalled } from '../../literature/recall/recall.ts';
import {
  embeddingServer,
  paperIndex,
  setEmbeddingServer,
} from '../../literature/recall/recall-service.ts';
import template from './paper-recall.html?raw';
import style from './paper-recall.css?raw';

/** Index the library's papers on this device, and ask them (ADR 0057). */
export class PaperRecallComponent extends BaseComponent {
  static tagName = 'paper-recall';

  constructor() {
    super(template, style);
  }

  init() {
    const build = this.querySelector<HTMLButtonElement>('.recall-build')!;
    const stop = this.querySelector<HTMLButtonElement>('.recall-stop')!;
    build.addEventListener('click', () => void paperIndex.build());
    stop.addEventListener('click', () => paperIndex.stop());
    const details = this.querySelector('details')!;
    details.addEventListener('toggle', () => {
      if (details.open) void paperIndex.describe();
    });

    const query = this.querySelector<HTMLInputElement>('.recall-query')!;
    const none = this.querySelector('.recall-none')!;
    let asked = 0;
    this.querySelector('.recall-form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const turn = ++asked;
      void paperIndex
        .recall(query.value)
        .catch((): Recalled[] => [])
        .then((hits) => {
          if (turn !== asked) return; // A later question is out.
          none.textContent = hits.length
            ? ''
            : 'No passage found. Index your papers first, or try other words.';
          this.querySelector('.recall-hits')!.replaceChildren(
            ...hits.map((h) => this.renderHit(h))
          );
        });
    });

    const server = this.querySelector<HTMLInputElement>('.recall-server')!;
    server.value = embeddingServer();
    this.querySelector('.recall-server-form')!.addEventListener('submit', (e) =>
      e.preventDefault()
    );
    server.addEventListener('change', () => {
      const ok = setEmbeddingServer(server.value);
      server.setCustomValidity(
        ok ? '' : 'Give an address on this computer: http://localhost:…'
      );
      if (ok) server.value = embeddingServer();
      else server.reportValidity();
    });

    const render = ({ running, status }: IndexState) => {
      build.disabled = running;
      stop.hidden = !running;
      this.querySelector('.recall-status')!.textContent = status;
    };
    render(paperIndex.store.getState());
    paperIndex.store.addEventListener('change', ((e: CustomEvent<IndexState>) =>
      render(e.detail)) as EventListener);
  }

  renderHit(hit: Recalled): HTMLLIElement {
    const li = (
      this.querySelector<HTMLTemplateElement>(
        '.recall-hit-template'
      )!.content.cloneNode(true) as DocumentFragment
    ).firstElementChild as HTMLLIElement;
    const where =
      hit.basis === 'abstract'
        ? 'abstract'
        : hit.page === null
          ? ''
          : `page ${hit.page} of the file`;
    li.querySelector('.recall-source')!.textContent = [
      `${hit.authors} ${hit.year}`.trim(),
      hit.title,
      where,
    ]
      .filter(Boolean)
      .join(' · ');
    li.querySelector('.recall-text')!.textContent = hit.text;
    li.querySelector('.recall-cite')!.textContent = `\\citep{${hit.key}}`;
    return li;
  }
}

if (!customElements.get(PaperRecallComponent.tagName)) {
  customElements.define(PaperRecallComponent.tagName, PaperRecallComponent);
}
