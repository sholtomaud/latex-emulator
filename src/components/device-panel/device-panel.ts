import { BaseComponent } from '../../core/base-component.ts';
import { syncStore } from '../../store/sync-store.ts';
import type { SyncStoreState } from '../../store/sync-store.ts';
import { syncActions } from '../../sync/sync-service.ts';
import type { LinkStatus } from '../../sync/link.ts';
import template from './device-panel.html?raw';
import style from './device-panel.css?raw';

const STATES: Record<LinkStatus, string> = {
  away: 'Not open there',
  connecting: 'Connecting…',
  connected: 'Connected',
  blocked: 'Can’t connect directly: try both on the same Wi-Fi',
  unreachable: 'Offline',
};

/** The empty margin the standard asks for, in squares. */
const QUIET = 4;
const SQUARE = 8;

/** The devices this one is paired with, and pairing another (ADR 0103). */
export class DevicePanelComponent extends BaseComponent {
  static tagName = 'device-panel';

  constructor() {
    super(template, style);
  }

  init() {
    const on = (cls: string, fn: () => void) =>
      this.querySelector(cls)!.addEventListener('click', fn);
    on('.devices-pair', () => void syncActions.showCode());
    on('.devices-cancel', () => syncActions.cancel());
    on('.devices-copy', async () => {
      const { pairing } = syncStore.getState();
      if (!pairing || pairing === 'joining') return;
      await navigator.clipboard.writeText(pairing.link);
      syncStore.setState({
        status: 'Link copied. Open it on the other device.',
      });
    });
    const link = this.querySelector<HTMLInputElement>('.devices-link')!;
    this.querySelector('.devices-form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      void syncActions.join(link.value);
      link.value = '';
    });
    this.render(syncStore.getState());
    syncStore.addEventListener('change', ((e: CustomEvent<SyncStoreState>) =>
      this.render(e.detail)) as EventListener);
  }

  render({ available, devices, pairing, status }: SyncStoreState) {
    const q = <T extends HTMLElement>(cls: string) =>
      this.querySelector<T>(cls)!;
    q('.devices').hidden = !available;
    q('.devices-none').hidden = devices.length > 0 || pairing !== null;
    const code = pairing === 'joining' ? null : pairing;
    q('.devices-code').hidden = !code;
    if (code) this.draw(code.squares);
    q('.devices-start').hidden = pairing !== null;
    q('.devices-paste').hidden = pairing !== null;
    q('.devices-status').textContent = status;
    const item = this.querySelector('template')!.content;
    q('.devices-list').replaceChildren(
      ...devices.map((d) => {
        const li = item.cloneNode(true) as DocumentFragment;
        li.querySelector('.device-name')!.textContent = d.name;
        li.querySelector('.device-state')!.textContent = STATES[d.status];
        const remove = li.querySelector<HTMLButtonElement>('.device-remove')!;
        remove.setAttribute('aria-label', `Remove ${d.name}`);
        remove.addEventListener('click', () => void syncActions.remove(d.id));
        return li;
      })
    );
  }

  draw(squares: boolean[][]) {
    const canvas = this.querySelector<HTMLCanvasElement>('.devices-qr')!;
    const size = (squares.length + 2 * QUIET) * SQUARE;
    canvas.width = canvas.height = size;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, size, size);
    c.fillStyle = '#000';
    for (const [y, row] of squares.entries())
      for (const [x, dark] of row.entries())
        if (dark)
          c.fillRect(
            (x + QUIET) * SQUARE,
            (y + QUIET) * SQUARE,
            SQUARE,
            SQUARE
          );
  }
}

if (!customElements.get(DevicePanelComponent.tagName)) {
  customElements.define(DevicePanelComponent.tagName, DevicePanelComponent);
}
