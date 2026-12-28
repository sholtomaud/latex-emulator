import { BaseComponent } from '../../core/base-component.ts';
import { callArgs } from '../../commands/agents.ts';
import type { AgentsState } from '../../commands/agents.ts';
import { agents, hasWebMcp } from '../../commands/agents-service.ts';
import type { Access } from '../../commands/command.ts';
import template from './agent-access.html?raw';
import style from './agent-access.css?raw';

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
    this.render(agents.store.getState());
    agents.store.addEventListener('change', ((e: CustomEvent<AgentsState>) =>
      this.render(e.detail)) as EventListener);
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
        }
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
