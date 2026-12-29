import { BaseComponent } from '../../core/base-component.ts';
import { assistant, assistantKeys } from '../../assistant/assistant-service.ts';
import type { AssistantState } from '../../assistant/assistant-controller.ts';
import { PROVIDER_IDS, PROVIDERS } from '../../assistant/providers.ts';
import { bridge } from '../../commands/bridge-service.ts';
import { appVault } from '../../storage/app-vault.ts';
import { rememberWhere } from '../../storage/vault.ts';
import type { ProviderId } from '../../assistant/providers.ts';
// Also starts the service: agents are heard whether or not this is open.
import '../agent-access/agent-access.ts';
import { agentsAllowed } from '../../commands/agents-service.ts';
import { policy, ramOnly } from '../../policy/policy-service.ts';
import { ASSISTANT_OFF } from '../../assistant/assistant-controller.ts';
import template from './assistant-setup.html?raw';
import style from './assistant-setup.css?raw';

/**
 * Assistant setup, a view of the primary side bar (ADR 0022, 0023): which
 * provider the chat uses, each provider's key, model and (for a local
 * server) address, with Load models and Test connection.
 */
export class AssistantSetupComponent extends BaseComponent {
  static tagName = 'assistant-setup';

  constructor() {
    super(template, style);
  }

  init() {
    const host = this.querySelector<HTMLElement>('.setup-providers')!;
    const tpl = this.querySelector<HTMLTemplateElement>('.provider-template')!;
    const keysNote = this.querySelector<HTMLElement>('.setup-keys-note')!;
    const unlock = this.querySelector<HTMLButtonElement>('.setup-unlock')!;

    // Where Remember keeps keys: the password manager (which may ask the
    // user, so reading is on request), or encrypted on this device (no
    // prompt, so saved keys are read at once). See src/storage/vault.ts.
    const how = appVault.how;
    keysNote.textContent =
      how === 'password-manager'
        ? 'Keys are kept for this session. Tick “Remember” to save them with this browser’s passwords; the browser may ask first.'
        : how === 'encrypted'
          ? 'Keys are kept for this session. Tick “Remember” to keep them on this device, encrypted: this browser has no password manager the app can use.'
          : ramOnly
            ? 'Keys are kept in this tab’s memory only.'
            : 'This browser can’t store keys safely, so they are kept for this session only and asked for again after a reload.';
    unlock.hidden = how !== 'password-manager';
    if (how === 'encrypted') void assistantKeys.unlock();
    unlock.addEventListener('click', async () => {
      unlock.disabled = true;
      const found = await assistantKeys.unlock();
      void bridge.check();
      unlock.disabled = false;
      unlock.hidden = found;
      if (!found) keysNote.textContent = 'No saved keys were found.';
    });

    this.querySelector<HTMLElement>('agent-access')!.hidden = !agentsAllowed;
    const limits = policy?.assistant;
    if (limits && !limits.providers.length) {
      this.querySelector('.setup-intro')!.textContent = ASSISTANT_OFF;
      keysNote.hidden = unlock.hidden = true;
    }
    const rows = new Map<ProviderId, () => void>();
    for (const id of limits?.providers ?? PROVIDER_IDS) {
      const info = PROVIDERS[id];
      const row = tpl.content.firstElementChild!.cloneNode(true) as HTMLElement;
      row.dataset.provider = id;
      row.setAttribute('aria-label', info.name);
      const q = <T extends Element>(s: string) => row.querySelector<T>(s)!;
      const use = q<HTMLInputElement>('.provider-use');
      const url = q<HTMLInputElement>('.provider-url');
      const key = q<HTMLInputElement>('.provider-key');
      const remember = q<HTMLInputElement>('.provider-remember');
      const model = q<HTMLInputElement>('.provider-model');
      const suggest = q<HTMLInputElement>('.provider-suggest-model');
      const models = q<HTMLDataListElement>('.provider-models');
      const status = q<HTMLElement>('.provider-status');
      q('.provider-name').textContent = info.name;
      q('.provider-help').textContent =
        id === 'local' && limits?.localServers.length
          ? `Provided by ${policy!.organisation}: ${limits.localServers.join(', ')}`
          : info.keyHelp;
      q('.key-label').textContent = info.needsKey
        ? 'API key'
        : 'API key (optional)';
      // Accessible names that say which provider each control is for.
      use.setAttribute('aria-label', `Use ${info.name}`);
      url.setAttribute('aria-label', `${info.name} server address`);
      key.setAttribute('aria-label', `${info.name} API key`);
      remember.setAttribute('aria-label', `Remember the ${info.name} key`);
      model.setAttribute('aria-label', `${info.name} model`);
      q<HTMLButtonElement>('.provider-load').setAttribute(
        'aria-label',
        `Load ${info.name} models`
      );
      q<HTMLButtonElement>('.provider-test').setAttribute(
        'aria-label',
        `Test ${info.name} connection`
      );
      models.id = `assistant-models-${id}`;
      model.setAttribute('list', models.id);
      suggest.setAttribute('aria-label', `${info.name} suggestions model`);
      suggest.setAttribute('list', models.id);
      suggest.placeholder = info.suggestModel ?? 'the same model';
      suggest.addEventListener('change', () =>
        assistant.setSuggestModel(id, suggest.value)
      );
      model.placeholder =
        info.defaultModel ||
        (id === 'local' ? 'the server’s model' : 'Load models, or type one');
      q<HTMLElement>('.field-url').hidden = id !== 'local';
      q<HTMLElement>('.provider-remember-label').hidden =
        !assistantKeys.canRemember;
      q<HTMLElement>('.provider-remember-text').textContent =
        `Remember ${rememberWhere(appVault.how)}`;

      const toolsBox = q<HTMLInputElement>('.provider-tools');
      toolsBox.setAttribute('aria-label', `Let ${info.name} use tools`);
      toolsBox.title =
        id === 'local'
          ? 'llama.cpp needs --jinja and a model that calls tools (Qwen3, Llama 3.1+…)'
          : 'Read the document (where allowed), work with comments, make zettels in Zotero';
      toolsBox.addEventListener('change', () =>
        assistant.setToolsEnabled(id, toolsBox.checked)
      );
      use.addEventListener(
        'change',
        () => use.checked && assistant.setProvider(id)
      );
      url.addEventListener('change', () => {
        const problem = assistant.setLocalBaseUrl(url.value);
        status.textContent = problem ?? '';
        url.setAttribute('aria-invalid', String(!!problem));
      });
      const saveKey = async () => {
        try {
          await assistantKeys.set(id, key.value.trim(), remember.checked);
          status.textContent = '';
        } catch {
          status.textContent =
            'The browser didn’t save the key; it is kept for this session.';
        }
      };
      key.addEventListener('change', () => void saveKey());
      remember.addEventListener('change', () => void saveKey());
      model.addEventListener('change', () =>
        assistant.setModel(id, model.value)
      );
      q('.provider-load').addEventListener('click', async () => {
        status.textContent = 'Loading models…';
        try {
          const ids = await assistant.loadModels(id);
          models.replaceChildren(
            ...ids.map((m) =>
              Object.assign(document.createElement('option'), { value: m })
            )
          );
          status.textContent = ids.length
            ? `${ids.length} models: choose one in Model.`
            : 'The server listed no models.';
        } catch (e) {
          status.textContent = e instanceof Error ? e.message : String(e);
        }
      });
      q('.provider-test').addEventListener('click', async () => {
        status.textContent = 'Testing…';
        status.textContent = await assistant.testConnection(id);
      });

      rows.set(id, () => {
        const s = assistant.store.getState();
        use.checked = s.settings.provider === id;
        row.classList.toggle('chosen', use.checked);
        if (document.activeElement !== url) url.value = s.settings.localBaseUrl;
        if (document.activeElement !== model)
          model.value = s.settings.models[id] ?? '';
        if (document.activeElement !== suggest)
          suggest.value = s.settings.suggestModels[id] ?? '';
        if (document.activeElement !== key) key.value = assistantKeys.get(id);
        remember.checked = assistantKeys.remembered(id);
        toolsBox.checked = assistant.toolsEnabled(id);
      });
      host.append(row);
    }
    const render = () => rows.forEach((r) => r());
    render();
    assistant.store.addEventListener('change', ((
      _e: CustomEvent<AssistantState>
    ) => render()) as EventListener);
    assistantKeys.addEventListener('change', render);
  }
}

if (!customElements.get(AssistantSetupComponent.tagName)) {
  customElements.define(
    AssistantSetupComponent.tagName,
    AssistantSetupComponent
  );
}
