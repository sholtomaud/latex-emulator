import { siteUrl } from '../../util/site.ts';
import { BaseComponent } from '../../core/base-component.ts';
import type { AgentsState } from '../../commands/agents.ts';
import { agents, hasWebMcp } from '../../commands/agents-service.ts';
import { BROWSER, callArgs } from '../../commands/agents.ts';
import { bridge, bridgeStore } from '../../commands/bridge-service.ts';
import type { BridgeState } from '../../commands/bridge-service.ts';
import type { Access } from '../../commands/command.ts';
import template from './agent-access.html?raw';
import style from './agent-access.css?raw';

const FAILURES = {
  'not-running':
    'The bridge didn’t answer. Start it, and allow this site to reach devices on your computer if the browser asks.',
  'wrong-code': 'That isn’t the code. Check the terminal and try again.',
  locked: 'Too many wrong codes. Restart the bridge for a new one.',
  refused: 'The bridge doesn’t accept this site.',
};

/** What the author should know about the connection. */
function statusText({ status, failure }: BridgeState): string {
  switch (status.state) {
    case 'connected':
      return `Connected to the bridge (${status.version}).`;
    case 'connecting':
      return 'Connecting…';
    case 'waiting':
      return 'The bridge isn’t running. Start it again and the app connects by itself.';
    default:
      return failure
        ? FAILURES[failure]
        : status.state === 'forgotten'
          ? 'The bridge no longer knows this app. Connect again.'
          : '';
  }
}

/** Rows of the log shown at once; the rest is kept. */
const SHOWN = 100;

/**
 * Outside agents, in Assistant setup (ADR 0054): what each may do with the
 * open document, and the log of its calls. This is the only place a
 * permission can be changed.
 */
export class AgentAccessComponent extends BaseComponent {
  static tagName = 'agent-access';

  constructor() {
    super(template, style);
  }

  init() {
    this.querySelector('.agents-note')!.textContent = hasWebMcp
      ? 'This browser lets its agents find these tools on this page (WebMCP).'
      : 'This browser has no agents that can use a page’s tools (WebMCP).';
    this.querySelector('.agents-clear')!.addEventListener(
      'click',
      () => void agents.clearLog()
    );
    this.wireBridge();
    this.render(agents.store.getState());
    agents.store.addEventListener('change', ((e: CustomEvent<AgentsState>) =>
      this.render(e.detail)) as EventListener);
  }

  private wireBridge() {
    const get = <T extends HTMLElement>(name: string) =>
      this.querySelector<T>(`.${name}`)!;
    get<HTMLAnchorElement>('bridge-get').href = siteUrl(
      'bridge/latex-emulator-bridge.mjs'
    );
    const code = get<HTMLInputElement>('bridge-code');
    get('bridge-pair').addEventListener('submit', async (e) => {
      e.preventDefault();
      await bridge.connect(code.value);
      code.value = '';
    });
    const remember = get<HTMLInputElement>('bridge-remember-input');
    remember.addEventListener('change', () =>
      bridge.setRemember(remember.checked)
    );
    get('bridge-disconnect').addEventListener(
      'click',
      () => void bridge.disconnect()
    );

    const made = get('bridge-new');
    const name = get<HTMLInputElement>('bridge-name');
    get('bridge-add').addEventListener('submit', async (e) => {
      e.preventDefault();
      const added = await bridge.addAgent(name.value);
      if (!added) return;
      name.value = '';
      get('bridge-command').textContent =
        `claude mcp add --transport http latex-emulator ${added.url} --header "Authorization: Bearer ${added.token}"`;
      made.hidden = false;
    });
    get('bridge-copy').addEventListener('click', async () => {
      await navigator.clipboard.writeText(
        get('bridge-command').textContent ?? ''
      );
      get('bridge-copy').textContent = 'Copied';
      setTimeout(() => (get('bridge-copy').textContent = 'Copy'), 2000);
    });

    const show = (state: BridgeState) => {
      const { state: is } = state.status;
      const paired = is !== 'off' && is !== 'forgotten';
      get('bridge-status').textContent = statusText(state);
      get('bridge-pair').hidden = paired;
      get('bridge-disconnect').hidden = !paired;
      get('bridge-add').hidden = is !== 'connected';
      if (!paired) {
        made.hidden = true;
        get('bridge-command').textContent = '';
      }
      get('bridge-remember').hidden = state.how === null;
      get('bridge-remember-text').textContent =
        state.how === 'password-manager'
          ? 'Remember this connection in the browser’s password manager'
          : 'Remember this connection on this device (encrypted)';
      remember.checked = state.remember;
    };
    show(bridgeStore.getState());
    bridgeStore.addEventListener('change', ((e: CustomEvent<BridgeState>) =>
      show(e.detail)) as EventListener);
  }

  private render({ agents: list, calls, documentId }: AgentsState) {
    const row = this.querySelector<HTMLTemplateElement>('.agent-template')!;
    const host = this.querySelector('.agents-list')!;
    const rows = new Map(
      [...host.children].map((li) => [(li as HTMLElement).dataset.agent, li])
    );
    host.replaceChildren(
      ...list.map((agent) => {
        // Kept while it is there: replacing a select closes it.
        let li = rows.get(agent.id) as HTMLElement | undefined;
        if (!li) {
          li = row.content.firstElementChild!.cloneNode(true) as HTMLElement;
          li.dataset.agent = agent.id;
          const choice = li.querySelector('select')!;
          choice.addEventListener(
            'change',
            () => void agents.allow(agent.id, choice.value as Access)
          );
          li.querySelector('.agent-remove')!.addEventListener(
            'click',
            () => void bridge.removeAgent(agent.id)
          );
        }
        const remove = li.querySelector('.agent-remove');
        // The browser's own agents can only be refused.
        if (agent.id === BROWSER) remove?.remove();
        remove?.setAttribute('aria-label', `Remove ${agent.name}`);
        li.querySelector('.agent-name')!.textContent = agent.name;
        const choice = li.querySelector('select')!;
        choice.value = (documentId && agent.access[documentId]) || 'none';
        choice.disabled = !documentId;
        return li;
      })
    );

    const log = this.querySelector<HTMLDetailsElement>('.agents-log')!;
    log.hidden = !calls.length;
    log.querySelector('.agents-log-title')!.textContent =
      `${calls.length} ${calls.length === 1 ? 'call' : 'calls'} on this document`;
    const entry = this.querySelector<HTMLTemplateElement>('.call-template')!;
    log.querySelector('.agents-calls')!.replaceChildren(
      ...calls.slice(0, SHOWN).map((c) => {
        const li = entry.content.firstElementChild!.cloneNode(
          true
        ) as HTMLElement;
        const put = (name: string, text: string) =>
          (li.querySelector(`.${name}`)!.textContent = text);
        put('call-command', c.command);
        put('call-who', `${c.agent}, ${new Date(c.at).toLocaleString()}`);
        put('call-intent', c.intent);
        put('call-args', callArgs(c));
        put('call-outcome', c.outcome === 'ok' ? 'Done.' : c.message);
        return li;
      })
    );
  }
}

if (!customElements.get(AgentAccessComponent.tagName)) {
  customElements.define(AgentAccessComponent.tagName, AgentAccessComponent);
}
