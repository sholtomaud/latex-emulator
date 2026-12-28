import { BaseComponent } from '../../core/base-component.ts';
import {
  addAndIndex,
  libraryKey,
  targetFile,
} from '../../literature/literature-service.ts';
import { workOf } from '../../literature/access/links.ts';
import { paperLink, shortNames, webUrl } from '../../literature/paper.ts';
import type { Paper } from '../../literature/paper.ts';
import { radar } from '../../literature/radar/radar-service.ts';
import type {
  RadarState,
  RelatedPaper,
  Stance,
} from '../../literature/radar/radar.ts';
import type { Person } from '../../literature/radar/people.ts';
import { framing } from '../../literature/radar/replication.ts';
import type { Material, Repeat } from '../../literature/radar/replication.ts';
import { bibStore } from '../../store/bib-store.ts';
import { requestInsert } from '../../store/editor-bridge.ts';
import { accessLinks } from '../access-links/access-links.ts';
import template from './related-work.html?raw';
import style from './related-work.css?raw';

const FRAMINGS: Record<Exclude<Stance, 'new'>, [Repeat, string][]> = {
  replication: [
    ['direct', 'Insert: direct replication'],
    ['conceptual', 'Insert: conceptual replication'],
  ],
  extension: [['extension', 'Insert: extension']],
};

/** Work close to this document: said already, or worth repeating (ADR 0058). */
export class RelatedWorkComponent extends BaseComponent {
  static tagName = 'related-work';
  papers = new WeakMap<Element, Paper>();
  shown: RadarState | null = null;

  constructor() {
    super(template, style);
  }

  init() {
    const on = this.querySelector<HTMLInputElement>('.radar-on')!;
    on.addEventListener('change', () => radar.setOn(on.checked));
    const stance = this.querySelector<HTMLSelectElement>('.radar-stance')!;
    stance.addEventListener('change', () =>
      radar.setStance(stance.value as Stance)
    );
    this.querySelector('.radar-look')!.addEventListener(
      'click',
      () => void radar.look()
    );
    this.querySelector('.radar-stop')!.addEventListener('click', () =>
      radar.stop()
    );
    this.render(radar.store.getState());
    radar.store.addEventListener('change', ((e: CustomEvent<RadarState>) =>
      this.render(e.detail)) as EventListener);
    bibStore.addEventListener('change', () => this.showLibrary());
  }

  clone<T extends HTMLElement>(cls: string): T {
    return (
      this.querySelector<HTMLTemplateElement>(cls)!.content.cloneNode(
        true
      ) as DocumentFragment
    ).firstElementChild as T;
  }

  render(state: RadarState) {
    const was = this.shown;
    this.shown = state;
    this.querySelector<HTMLInputElement>('.radar-on')!.checked = state.on;
    this.querySelector<HTMLSelectElement>('.radar-stance')!.value =
      state.stance;
    this.querySelector<HTMLButtonElement>('.radar-look')!.disabled =
      state.running;
    this.querySelector<HTMLElement>('.radar-stop')!.hidden = !state.running;
    this.querySelector('.radar-status')!.textContent = state.status;
    this.querySelector('.radar-searched')!.textContent = state.searched.length
      ? `Searched for: ${state.searched.join('; ')}.`
      : '';
    // Lists are rebuilt only when they change, so they keep the focus.
    if (was?.found !== state.found || was.stance !== state.stance)
      this.querySelector('.radar-found')!.replaceChildren(
        ...state.found.map((f) => this.renderPaper(f, state.stance))
      );
    if (was?.people !== state.people) this.renderPeople(state);
    if (was?.original !== state.original || was.stance !== state.stance)
      this.renderOriginal(state);
    this.showLibrary();
  }

  renderPaper(f: RelatedPaper, stance: Stance): HTMLLIElement {
    const li = this.clone<HTMLLIElement>('.radar-item-template');
    const { paper } = f;
    this.papers.set(li, paper);
    li.append(accessLinks(workOf(paper), webUrl(paper.openAccess)));
    // The same overlap is news to one author and the point for another.
    li.querySelector('.radar-badge')!.textContent =
      f.relation !== 'same'
        ? ''
        : stance === 'new'
          ? 'Much the same has been said'
          : 'Reports what you repeat';
    this.link(li.querySelector('.radar-title')!, paper);
    li.querySelector('.radar-meta')!.textContent = [
      shortNames(paper.authors),
      paper.year,
      paper.venue,
      paper.kind,
    ]
      .filter(Boolean)
      .join(' · ');
    li.querySelector('.radar-why')!.textContent = f.why;
    const quote = li.querySelector<HTMLElement>('.radar-quote')!;
    quote.textContent = f.quote;
    quote.hidden = !f.quote;
    const add = li.querySelector<HTMLButtonElement>('.radar-add')!;
    add.addEventListener('click', () => void this.add(paper, add));
    const replicate = li.querySelector<HTMLButtonElement>('.radar-replicate')!;
    replicate.textContent =
      stance === 'extension' ? 'I’m extending this' : 'I’m replicating this';
    replicate.setAttribute(
      'aria-label',
      `${replicate.textContent}: “${paper.title}”`
    );
    replicate.addEventListener('click', () => void radar.replicate(paper));
    return li;
  }

  link(a: HTMLAnchorElement, paper: Paper) {
    a.textContent = paper.title;
    const href = paperLink(paper);
    if (href) a.href = href;
    else a.removeAttribute('href');
  }

  /** Its key once it is in the library, or ''. */
  async add(paper: Paper, button: HTMLButtonElement): Promise<string> {
    button.disabled = true;
    try {
      const problem = await addAndIndex(paper);
      if (problem) this.querySelector('.radar-status')!.textContent = problem;
    } finally {
      button.disabled = false;
    }
    return libraryKey(paper);
  }

  renderOriginal({ original, stance }: RadarState) {
    const section = this.querySelector<HTMLElement>('.radar-original')!;
    section.hidden = !original || stance === 'new';
    if (!original || stance === 'new') return;
    const { paper, materials, failed } = original;
    this.link(section.querySelector('.radar-original-title')!, paper);
    section.querySelector('.radar-materials-status')!.textContent = !materials
      ? 'Looking for its data and code…'
      : [
          materials.length
            ? 'Its data and code:'
            : 'No data or code found for it. Ask its authors.',
          failed ? 'DataCite didn’t answer, so there may be more.' : '',
        ]
          .filter(Boolean)
          .join(' ');
    section
      .querySelector('.radar-materials')!
      .replaceChildren(...(materials ?? []).map((m) => this.renderMaterial(m)));
    section.querySelector('.radar-framings')!.replaceChildren(
      ...FRAMINGS[stance].map(([kind, label]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'radar-button';
        button.textContent = label;
        button.title = framing(kind, '…');
        button.addEventListener('click', async () => {
          const key = libraryKey(paper) || (await this.add(paper, button));
          if (key) requestInsert(framing(kind, key), null);
        });
        return button;
      })
    );
  }

  renderMaterial(m: Material): HTMLElement {
    const li = this.clone('.radar-material-template');
    li.querySelector('.radar-kind')!.textContent = `${m.kind}:`;
    const a = li.querySelector('a')!;
    a.textContent = m.title;
    a.href = m.url;
    return li;
  }

  renderPeople({ people: { people, groups } }: RadarState) {
    const section = this.querySelector<HTMLElement>('.radar-people')!;
    section.hidden = !people.length;
    section.querySelector('.radar-groups')!.textContent = `${
      groups
        ? `${groups} group${groups === 1 ? '' : 's'} published on this in the last two years.`
        : 'They published on this in the last two years.'
    } From the papers’ public records.`;
    section
      .querySelector('.radar-people-list')!
      .replaceChildren(...people.map((p) => this.renderPerson(p)));
  }

  renderPerson(p: Person): HTMLElement {
    const li = this.clone('.radar-person-template');
    li.querySelector('.radar-name')!.textContent = p.name;
    const orcid = li.querySelector<HTMLAnchorElement>('.radar-orcid')!;
    orcid.hidden = !p.orcid;
    if (p.orcid) {
      orcid.href = `https://orcid.org/${p.orcid}`;
      orcid.setAttribute('aria-label', `ORCID profile of ${p.name}`);
    }
    const meta = li.querySelector<HTMLElement>('.radar-meta')!;
    meta.textContent = [
      p.institution,
      `${p.papers.length} paper${p.papers.length === 1 ? '' : 's'} here`,
    ]
      .filter(Boolean)
      .join(' · ');
    meta.title = p.papers.join('\n');
    return li;
  }

  /** Papers already in the library say so instead of offering Add. */
  showLibrary() {
    const items = this.querySelectorAll('.radar-item');
    if (!items.length) return;
    const file = targetFile();
    for (const li of items) {
      const paper = this.papers.get(li)!;
      const key = libraryKey(paper);
      const add = li.querySelector<HTMLButtonElement>('.radar-add')!;
      add.hidden = !!key;
      add.setAttribute('aria-label', `Add “${paper.title}” to ${file}.bib`);
      li.querySelector('.radar-have')!.textContent = key
        ? `In your library: \\citep{${key}}`
        : '';
    }
  }
}

if (!customElements.get(RelatedWorkComponent.tagName)) {
  customElements.define(RelatedWorkComponent.tagName, RelatedWorkComponent);
}
