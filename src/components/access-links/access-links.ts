import { BaseComponent } from '../../core/base-component.ts';
import {
  accessStore,
  openCopy,
} from '../../literature/access/access-service.ts';
import {
  openUrl,
  proxied,
  scholarLink,
} from '../../literature/access/links.ts';
import type { Work } from '../../literature/access/links.ts';
import template from './access-links.html?raw';
import style from './access-links.css?raw';

/** Ways to one work's full text (ADR 0059). Make it with accessLinks(). */
export class AccessLinksComponent extends BaseComponent {
  static tagName = 'access-links';
  work: Work | null = null;
  /** A free copy already known, or ''. */
  free = '';

  constructor() {
    super(template, style);
  }

  init() {
    this.querySelector('.access-find')!.addEventListener(
      'click',
      () => void this.find()
    );
    this.render();
  }

  // These come and go with their lists, so they let go of the store.
  connectedCallback() {
    super.connectedCallback();
    accessStore.addEventListener('change', this.render);
    this.render();
  }
  disconnectedCallback() {
    accessStore.removeEventListener('change', this.render);
  }

  render = () => {
    const { work, free } = this;
    if (!work) return;
    const { resolver, proxy } = accessStore.getState();
    const link = (cls: string, name: string, href: string) => {
      const a = this.querySelector<HTMLAnchorElement>(cls)!;
      a.hidden = !href;
      if (href) a.href = href;
      a.setAttribute('aria-label', `${name}: “${work.title}”`);
    };
    link(
      '.access-library',
      'Your library',
      resolver && openUrl(resolver, work)
    );
    link(
      '.access-proxy',
      'Publisher, by proxy',
      proxy && work.doi && proxied(proxy, `https://doi.org/${work.doi}`)
    );
    link('.access-free', 'Free copy', free);
    link('.access-scholar', 'Google Scholar', scholarLink(work));
    const find = this.querySelector<HTMLButtonElement>('.access-find')!;
    find.hidden = !!free || !work.doi;
    find.setAttribute('aria-label', `Find a free copy: “${work.title}”`);
  };

  async find() {
    const button = this.querySelector<HTMLButtonElement>('.access-find')!;
    const status = this.querySelector('.access-status')!;
    button.disabled = true;
    status.textContent = 'Looking…';
    const copy = await openCopy(this.work!.doi);
    button.disabled = false;
    status.textContent =
      copy.state === 'none'
        ? 'No free copy found.'
        : copy.state === 'failed'
          ? `${copy.by} didn’t answer.`
          : copy.version;
    if (copy.state !== 'found') return;
    this.free = copy.url;
    this.render();
    this.querySelector<HTMLElement>('.access-free')!.focus();
  }
}

if (!customElements.get(AccessLinksComponent.tagName)) {
  customElements.define(AccessLinksComponent.tagName, AccessLinksComponent);
}

export function accessLinks(work: Work, free = ''): HTMLElement {
  const el = new AccessLinksComponent();
  el.work = work;
  el.free = free;
  return el;
}
