import { BaseComponent } from '../../core/base-component.ts';
import { privacyStatement } from '../../policy/policy.ts';
import { blockedStore, policy, ramOnly } from '../../policy/policy-service.ts';
import template from './privacy-bar.html?raw';
import style from './privacy-bar.css?raw';

/**
 * What this copy of the app may connect to, and that a RAM-only tab keeps
 * nothing (#68, ADR 0065). Shown only with a policy or in RAM-only mode.
 */
export class PrivacyBarComponent extends BaseComponent {
  static tagName = 'privacy-bar';

  constructor() {
    super(template, style);
  }

  init() {
    const set = (cls: string, text: string) =>
      (this.querySelector(cls)!.textContent = text);
    const { headline, hosts, ram } = privacyStatement(policy, ramOnly);
    set('.privacy-headline', headline && `🔒 ${headline}`);
    set('.privacy-ram', ram);
    this.querySelector<HTMLElement>('.privacy-limits')!.hidden = !ram;
    set('.privacy-hosts', hosts.length ? `Allowed: ${hosts.join(', ')}.` : '');
    const { licence, contact, organisation } = policy ?? {};
    set(
      '.privacy-licence',
      licence
        ? [
            `Licensed to ${licence.holder || organisation}`,
            licence.reference,
            licence.expires && `until ${licence.expires}`,
          ]
            .filter(Boolean)
            .join(', ') + '.'
        : ''
    );
    set(
      '.privacy-contact',
      policy
        ? `Set up by ${organisation || 'your organisation'}${contact ? `. Questions: ${contact}` : ''}.`
        : ''
    );
    const blocked = () => {
      const { host } = blockedStore.getState();
      set('.privacy-blocked', host && `Not allowed here: ${host}`);
    };
    blocked();
    blockedStore.addEventListener('change', blocked);
  }
}

if (!customElements.get(PrivacyBarComponent.tagName)) {
  customElements.define(PrivacyBarComponent.tagName, PrivacyBarComponent);
}

export function showPrivacyBar(): void {
  document.body.classList.add('with-privacy-bar');
  document.body.append(new PrivacyBarComponent());
}
