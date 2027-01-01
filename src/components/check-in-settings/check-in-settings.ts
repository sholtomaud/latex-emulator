import { BaseComponent } from '../../core/base-component.ts';
import { assistant } from '../../assistant/assistant-service.ts';
import { PROVIDERS } from '../../assistant/providers.ts';
import { budgetLine } from '../../check-in/budget.ts';
import { ledgerStore, setLimit } from '../../check-in/check-in-service.ts';
import template from './check-in-settings.html?raw';
import style from './check-in-settings.css?raw';

/** The switch for check-ins, and how much they may use (ADR 0096). */
export class CheckInSettingsComponent extends BaseComponent {
  static tagName = 'check-in-settings';

  constructor() {
    super(template, style);
  }

  init() {
    const on = this.querySelector<HTMLInputElement>('[type=checkbox]')!;
    const limit = this.querySelector<HTMLInputElement>('[type=number]')!;
    const limits = this.querySelector<HTMLElement>('.check-in-limit')!;
    const used = this.querySelector('.check-in-used')!;
    on.addEventListener('change', () => assistant.setCheckingIn(on.checked));
    limit.addEventListener('change', () => {
      const n = Math.floor(limit.valueAsNumber);
      // Emptied or below 0: as it was.
      if (n >= 0) void setLimit(n);
      else show();
    });
    const show = () => {
      const { checkingIn, mayRead, settings } = assistant.store.getState();
      const ledger = ledgerStore.getState();
      on.checked = checkingIn;
      on.disabled = !mayRead;
      on.parentElement!.title = mayRead
        ? 'When you pause, it looks at how the document is coming along and chooses your top 3'
        : 'Let the assistant read this document first.';
      limits.hidden = !checkingIn;
      const free = settings.provider === 'local';
      limit.parentElement!.hidden = free;
      if (document.activeElement !== limit) limit.value = String(ledger.limit);
      const line = free
        ? `${PROVIDERS.local.name} costs nothing: no limit.`
        : budgetLine(ledger, new Date());
      if (used.textContent !== line) used.textContent = line;
    };
    assistant.store.addEventListener('change', show);
    ledgerStore.addEventListener('change', show);
    show();
  }
}

if (!customElements.get(CheckInSettingsComponent.tagName)) {
  customElements.define(
    CheckInSettingsComponent.tagName,
    CheckInSettingsComponent
  );
}
