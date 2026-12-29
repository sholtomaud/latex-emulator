import { alerts } from '../../alerts/alerts-service.ts';
import { dayText, dueText, today } from '../../career/submissions.ts';
import { BaseComponent } from '../../core/base-component.ts';
import { direction } from '../../direction/direction-service.ts';
import { summaryText, yearsText } from '../../direction/direction.ts';
import type {
  DirectionState,
  Findings,
  VenueFacts,
} from '../../direction/direction.ts';
import {
  SPAN,
  YEARS,
  changeText,
  evidenceUrl,
} from '../../direction/trends.ts';
import type { Moving, Venue } from '../../direction/trends.ts';
import type { Opportunity } from '../../feeds/feed.ts';
import { suggestKeywords } from '../../feeds/keywords.ts';
import { topicOf } from '../../literature/radar/topic.ts';
import { documentStore } from '../../store/document-store.ts';
import template from './direction-panel.html?raw';
import style from './direction-panel.css?raw';

/** Keywords suggested: a search for more would drift off the topic. */
const WORDS = 2;

interface Item {
  name: string;
  url?: string;
  meta?: string;
}

const n = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

/** Where the topic is going, and where the work could go (#81). */
export class DirectionPanelComponent extends BaseComponent {
  static tagName = 'direction-panel';
  shown: Findings | null = null;

  constructor() {
    super(template, style);
  }

  init() {
    const words = this.querySelector<HTMLTextAreaElement>('.direction-words')!;
    const source = () => documentStore.getState().source;
    const suggest = () => {
      // The keywords the author already chose for their alerts, if any.
      words.value =
        alerts.store.getState().words ||
        suggestKeywords(topicOf(source())).slice(0, WORDS).join(', ');
    };
    this.querySelector('.direction')!.addEventListener('toggle', () => {
      if (!words.value) suggest();
    });
    this.querySelector('.direction-suggest')!.addEventListener(
      'click',
      suggest
    );
    this.querySelector('.direction-look')!.addEventListener(
      'click',
      () => void direction.look(words.value, source())
    );
    this.querySelector('.direction-stop')!.addEventListener('click', () =>
      direction.stop()
    );
    direction.store.addEventListener('change', ((
      e: CustomEvent<DirectionState>
    ) => this.render(e.detail)) as EventListener);
  }

  render({ running, status, findings }: DirectionState) {
    this.querySelector<HTMLButtonElement>('.direction-look')!.disabled =
      running;
    this.querySelector<HTMLElement>('.direction-stop')!.hidden = !running;
    this.querySelector('.direction-status')!.textContent = status;
    if (this.shown === findings) return;
    this.shown = findings;
    this.querySelector('.direction-findings')!.replaceChildren(
      ...(findings ? this.sections(findings) : [])
    );
  }

  clone(selector: string): HTMLElement {
    const from = this.querySelector<HTMLTemplateElement>(selector)!;
    return from.content.firstElementChild!.cloneNode(true) as HTMLElement;
  }

  /** Left out when it has nothing to say. */
  section(heading: string, note: string, items: Item[]): HTMLElement[] {
    if (!items.length) return [];
    const section = this.clone('.direction-section-template');
    section.querySelector('.direction-heading')!.textContent = heading;
    section.setAttribute('aria-label', heading);
    section.querySelector('.direction-note')!.textContent = note;
    section.querySelector('.direction-list')!.append(
      ...items.map(({ name, url, meta }) => {
        const li = this.clone('.direction-item-template');
        const a = li.querySelector<HTMLAnchorElement>('.direction-name')!;
        a.textContent = name;
        if (url) a.href = url;
        li.querySelector('.direction-meta')!.textContent = meta ?? '';
        return li;
      })
    );
    return [section];
  }

  sections(f: Findings): HTMLElement[] {
    const lately = `${f.year - SPAN + 1} to ${f.year}`;
    const moved = (filter: string) => (m: Moving) => ({
      name: m.name,
      url: evidenceUrl(f.words, f.year, `${filter}:${m.key.split('/').at(-1)}`),
      meta: [n(m.count, 'paper'), changeText(m.change)]
        .filter(Boolean)
        .join(' · '),
    });
    const against = `Papers from ${lately}, and the change on the three years before, after taking out the growth of research as a whole.`;
    const now = today(new Date());
    const call = (o: Opportunity) => ({
      name: o.title,
      url: o.url,
      meta: [
        o.funder,
        o.closes
          ? `closes ${dueText(o.closes, now)} (${dayText(o.closes)})`
          : '',
      ]
        .filter(Boolean)
        .join(' · '),
    });
    const [trend] = this.section('The topic over ten years', summaryText(f), [
      {
        name: 'See these papers in OpenAlex',
        url: evidenceUrl(f.words, f.year),
      },
    ]);
    trend.append(this.years(f));
    return [
      trend,
      ...this.section(
        'Gaining papers',
        against,
        f.gaining.map(moved('primary_topic.id'))
      ),
      ...this.section(
        'Already crowded',
        'The largest narrower topics that aren’t gaining. A new paper there has more to stand out from.',
        f.crowded.map(moved('primary_topic.id'))
      ),
      ...this.section(
        'Other fields that use it',
        'The same work may matter more to one of these.',
        f.fields.map(moved('primary_topic.field.id'))
      ),
      ...this.section(
        'Journals and conferences',
        `Those with the most papers on the topic from ${lately}. Time to publication and fees are what open-access journals told DOAJ. Few journals publish an acceptance rate, and no open source collects them, so none are shown.`,
        f.venues.map((v) => ({
          name: v.name,
          url: venueUrl(v),
          meta: venueText(v),
        }))
      ),
      ...this.section(
        'Preprint routes',
        'Where preprints on it are kept.',
        f.servers.map((v) => ({
          name: v.name,
          url: venueUrl(v),
          meta: n(v.papers, 'paper'),
        }))
      ),
      ...this.section(
        'Who pays for it',
        `Funders named most in papers from ${lately}.`,
        f.funders.map((g) => ({
          name: g.name,
          url: `https://openalex.org/${encodeURIComponent(g.key)}`,
          meta: n(g.count, 'paper'),
        }))
      ),
      ...this.section(
        'Open now',
        'Funding and research tenders that match the keywords.',
        f.opportunities.map(call)
      ),
      ...this.section(
        'Governments asking for evidence',
        'Open consultations in the UK and proposed rules in the US. A short reply that cites your work can reach policy sooner than a paper.',
        f.consultations.map(call)
      ),
      ...this.section(
        'Before you publish',
        'These sentences may describe something that can be protected or sold. Publishing first, a preprint included, can rule out a patent in many countries. Talk to your university’s technology transfer office before you do.',
        f.signs.map((s) => ({ name: `“${s}”` }))
      ),
    ];
  }

  /** The counts as a table, with a bar for each year's papers. */
  years(f: Findings): HTMLElement {
    const table = this.clone('.direction-years-template');
    table.querySelector('caption')!.textContent =
      `By year, ${yearsText(f.year)}`;
    const columns: [string, number[]][] = [
      ['Papers', f.papers.counts],
      ...(f.preprints
        ? [['Preprints', f.preprints.counts] as [string, number[]]]
        : []),
      ...(f.grants?.some(Boolean)
        ? [['Grants', f.grants] as [string, number[]]]
        : []),
    ];
    const cell = (tag: 'th' | 'td', text: string) => {
      const el = document.createElement(tag);
      el.textContent = text;
      return el;
    };
    const head = table.querySelector('thead tr')!;
    columns.forEach(([name], i) => {
      const th = cell('th', name) as HTMLTableCellElement;
      th.scope = 'col';
      if (!i) th.colSpan = 2;
      head.append(th);
    });
    const most = Math.max(...f.papers.counts, 1);
    table.querySelector('tbody')!.append(
      ...Array.from({ length: YEARS }, (_, i) => {
        const tr = document.createElement('tr');
        const year = cell('th', String(f.year - YEARS + 1 + i));
        (year as HTMLTableCellElement).scope = 'row';
        const bar = document.createElement('span');
        bar.className = 'direction-bar';
        bar.style.width = `${(100 * f.papers.counts[i]) / most}%`;
        const barCell = cell('td', '');
        barCell.className = 'direction-bar-cell';
        barCell.setAttribute('aria-hidden', 'true');
        barCell.append(bar);
        tr.append(
          year,
          barCell,
          ...columns.map(([, counts]) =>
            cell('td', counts[i].toLocaleString('en'))
          )
        );
        return tr;
      })
    );
    return table;
  }
}

/** Its own page, or OpenAlex's page on it. */
const venueUrl = (v: Venue) =>
  v.url || `https://openalex.org/${encodeURIComponent(v.id)}`;

function venueText(v: VenueFacts): string {
  return [
    n(v.papers, 'paper'),
    v.type !== 'journal'
      ? v.type
      : v.openAccess
        ? 'open access'
        : 'subscription or hybrid',
    v.fee === 'no fee'
      ? 'no fee'
      : v.fee || v.apc
        ? `open-access fee ${v.fee || `about ${v.apc!.toLocaleString('en')} USD`}`
        : '',
    v.weeks ? `about ${n(v.weeks, 'week')} to publication` : '',
    v.citedness !== null
      ? `${v.citedness.toFixed(1)} citations a paper over two years`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

if (!customElements.get(DirectionPanelComponent.tagName)) {
  customElements.define(
    DirectionPanelComponent.tagName,
    DirectionPanelComponent
  );
}
