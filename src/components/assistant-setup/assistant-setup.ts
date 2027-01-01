import { BaseComponent } from '../../core/base-component.ts';
import { assistant, assistantKeys } from '../../assistant/assistant-service.ts';
import type { AssistantState } from '../../assistant/assistant-controller.ts';
import { PROVIDER_IDS, PROVIDERS } from '../../assistant/providers.ts';
import { bridge, bridgeStore } from '../../commands/bridge-service.ts';
import {
  appVault,
  moveVault,
  startVaultOver,
  usualKind,
} from '../../storage/app-vault.ts';
import type { VaultKind } from '../../storage/app-vault.ts';
import { passkeysWork } from '../../storage/passkey.ts';
import { KeyUnavailable } from '../../storage/wrapped-vault.ts';
import { rememberWhere } from '../../storage/vault.ts';
import type { ProviderId } from '../../assistant/providers.ts';
// Also starts the service: agents are heard whether or not this is open.
import '../agent-access/agent-access.ts';
import { agentsAllowed } from '../../commands/agents-service.ts';
import { keepsNothing, policy } from '../../policy/policy-service.ts';
import { ASSISTANT_OFF } from '../../assistant/assistant-controller.ts';
import template from './assistant-setup.html?raw';
import style from './assistant-setup.css?raw';

/** What each place protects against, and what it asks of the user. */
const KEPT: Record<VaultKind, string> = {
  'password-manager': '',
  encrypted: '',
  passkey:
    'Opening them takes your fingerprint, face or PIN once a session. Without the passkey they can’t be read, so keep the originals.',
  keychain:
    'A copy of this browser’s files can’t be read without this computer’s keychain. Programs you run can still ask the keychain.',
};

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
    const showHow = () => {
      const how = appVault.how;
      keysNote.textContent =
        how === 'password-manager'
          ? 'Keys are kept for this session. Tick “Remember” to save them with this browser’s passwords; the browser may ask first.'
          : how === 'passkey'
            ? 'Keys are kept for this session. Tick “Remember” to keep them on this device, encrypted and locked with your passkey.'
            : how === 'keychain'
              ? 'Keys are kept for this session. Tick “Remember” to keep them on this device, encrypted and locked by its keychain. They open while the bridge runs.'
              : how === 'encrypted'
                ? 'Keys are kept for this session. Tick “Remember” to keep them on this device, encrypted: this browser has no password manager the app can use.'
                : keepsNothing
                  ? 'Keys are kept in this tab’s memory only.'
                  : 'This browser can’t store keys safely, so they are kept for this session only and asked for again after a reload.';
      unlock.hidden = !appVault.asks;
    };
    showHow();
    if (appVault.how === 'encrypted') void assistantKeys.unlock();
    this.wireVault(showHow, unlock);
    unlock.addEventListener('click', async () => {
      unlock.disabled = true;
      const found = await this.openVault();
      unlock.disabled = false;
      if (found === null) return; // Reading again would ask again.
      void bridge.check();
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
      const provided =
        (id === 'local'
          ? limits?.localServers
          : id === 'azure'
            ? limits?.azureResources
            : null) ?? [];
      q('.provider-name').textContent = info.name;
      q('.provider-help').textContent = provided.length
        ? `Provided by ${policy!.organisation}: ${provided.join(', ')}`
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
        (id === 'local'
          ? 'the server’s model'
          : id === 'azure'
            ? 'the deployment’s name'
            : 'Load models, or type one');
      q<HTMLElement>('.field-url').hidden = id !== 'local' && id !== 'azure';
      if (id === 'azure') {
        url.placeholder = 'https://my-resource.openai.azure.com';
        // Its list is of models, and a deployment can have any name.
        q<HTMLElement>('.provider-load').hidden = true;
      }
      q<HTMLElement>('.provider-remember-label').hidden =
        !assistantKeys.canRemember;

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
        const problem =
          id === 'azure'
            ? assistant.setAzureBaseUrl(url.value)
            : assistant.setLocalBaseUrl(url.value);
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
        if (document.activeElement !== url)
          url.value =
            id === 'azure' ? s.settings.azureBaseUrl : s.settings.localBaseUrl;
        if (document.activeElement !== model)
          model.value = s.settings.models[id] ?? '';
        if (document.activeElement !== suggest)
          suggest.value = s.settings.suggestModels[id] ?? '';
        if (document.activeElement !== key) key.value = assistantKeys.get(id);
        remember.checked = assistantKeys.remembered(id);
        q('.provider-remember-text').textContent =
          `Remember ${rememberWhere(appVault.how)}`;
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
    appVault.addEventListener('change', render);
  }

  /** Read the saved keys. Null, and why, when they can't be opened. */
  private async openVault(): Promise<boolean | null> {
    const status = this.querySelector('.vault-status')!;
    const over = this.querySelector<HTMLElement>('.vault-over')!;
    try {
      await appVault.read();
    } catch (e) {
      if (!(e instanceof KeyUnavailable)) return false;
      status.textContent = e.message;
      over.hidden = false;
      return null;
    }
    status.textContent = '';
    over.hidden = true;
    return assistantKeys.unlock();
  }

  /** Where remembered secrets are kept, and moving them (ADR 0066). */
  private wireVault(showHow: () => void, unlock: HTMLButtonElement) {
    const field = this.querySelector<HTMLElement>('.setup-vault')!;
    const select = this.querySelector<HTMLSelectElement>('.vault-kind')!;
    const note = this.querySelector('.vault-note')!;
    const status = this.querySelector('.vault-status')!;
    const over = this.querySelector<HTMLButtonElement>('.vault-over')!;
    let passkeys = false;
    let reached = false;

    const show = () => {
      const { how } = appVault;
      const bridged = bridgeStore.getState().status;
      const keychain = bridged.state === 'connected' && bridged.keychain;
      const kinds = (['passkey', 'keychain'] as const).filter(
        (k) => k === how || (k === 'passkey' ? passkeys : keychain)
      );
      field.hidden = !usualKind || !kinds.length;
      select.replaceChildren(
        ...[usualKind!, ...kinds].map((k) =>
          Object.assign(document.createElement('option'), {
            value: k,
            textContent: rememberWhere(k),
          })
        )
      );
      select.value = how ?? '';
      note.textContent = field.hidden ? '' : KEPT[how!];
      // The bridge has come: the keychain can open the saved keys.
      if (keychain && !reached && how === 'keychain') void this.openVault();
      reached = keychain;
    };
    show();
    void passkeysWork().then((work) => {
      passkeys = work;
      show();
    });
    bridgeStore.addEventListener('change', show);
    appVault.addEventListener('change', () => {
      showHow();
      show();
    });

    select.addEventListener('change', async () => {
      const kind = select.value as VaultKind;
      const from = appVault.how;
      select.disabled = true;
      status.textContent = 'Moving your saved keys…';
      try {
        await bridge.readyFor(kind);
        await moveVault(kind);
        if (from === 'keychain') await bridge.leftKeychain();
        await assistantKeys.unlock();
        unlock.hidden = true;
        status.textContent =
          from === 'password-manager'
            ? 'Done. Delete “LaTeX Emulator keys” from this browser’s saved passwords too.'
            : 'Done.';
      } catch (e) {
        status.textContent = `Nothing was changed. ${e instanceof Error ? e.message : ''}`;
      }
      select.disabled = false;
      show();
    });
    over.addEventListener('click', async () => {
      await startVaultOver();
      assistantKeys.startedOver();
      over.hidden = true;
      status.textContent = 'Forgotten. Enter your keys again.';
    });
  }
}

if (!customElements.get(AssistantSetupComponent.tagName)) {
  customElements.define(
    AssistantSetupComponent.tagName,
    AssistantSetupComponent
  );
}
