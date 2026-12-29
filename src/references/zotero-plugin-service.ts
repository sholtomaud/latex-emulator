/**
 * Browser wiring for the Zotero plugin (ADR 0024): pairing, the status
 * check, and where the token is kept. It lasts for the session unless the
 * user ticks Remember; then it goes to the app's vault (vault.ts): the
 * browser's password manager where there is one, else encrypted on this
 * device. Nothing reaches 127.0.0.1 until the user opens the plugin
 * section or clicks Connect, so the browser's local-network prompt
 * follows a click.
 */
import { appVault } from '../storage/app-vault.ts';
import { zoteroPluginStore } from '../store/zotero-plugin-store.ts';
import {
  ADD_ITEM_METHOD,
  DECIDE_METHOD,
  LIBRARY_METHOD,
  MATERIAL_METHOD,
  REJECT_ZETTEL_METHOD,
  SUGGESTIONS_METHOD,
  ZETTELS_METHOD,
} from '../../zotero-plugin/src/protocol.ts';
import type { Suggestion } from '../../zotero-plugin/src/protocol.ts';
import type { PluginResult, PluginStatus } from './zotero-plugin.ts';
import {
  pairWithZotero,
  pairingCode,
  searchViaPlugin,
  callPlugin,
  callPluginTool,
  zoteroPluginInfo,
} from './zotero-plugin.ts';
import type { ZoteroSearch } from './zotero.ts';

const TOKEN = 'zotero-plugin-token';
/** This session's token; the vault holds it only if remembered. */
let sessionToken: string | null = null;
let rememberedInVault = false;
/** The first look for a remembered connection. */
let checking: Promise<void> | null = null;
/** The user has set Remember themselves: reading the vault must not undo it. */
let chose = false;

/**
 * A remembered token, read only if that can't make the browser ask:
 * search() also serves the citation typeahead, which runs while the user
 * types. Encrypted storage reads silently; the password manager or a
 * passkey may show a prompt, so it is used only once the plugin section has read it.
 */
async function savedTokenSilently(): Promise<string | null> {
  const token = appVault.asks
    ? (appVault.cached(TOKEN) ?? null)
    : await appVault.get(TOKEN).catch(() => null);
  if (token) sessionToken = token;
  return token;
}

const tokenNow = async () => sessionToken ?? (await savedTokenSilently());

const NOT_CONNECTED = {
  ok: false,
  message:
    'Zotero isn’t connected. To connect it: References → Zotero plugin → Connect.',
} as const;

function showSuggestions(r: PluginResult) {
  const list = r.ok && (r.result as { suggestions?: unknown })?.suggestions;
  if (Array.isArray(list))
    zoteroPluginStore.setState({
      suggestions: list as Suggestion[],
      suggestionProblem: '',
    });
  else if (!r.ok) zoteroPluginStore.setState({ suggestionProblem: r.message });
}

const show = (status: PluginStatus) => zoteroPluginStore.setState({ status });

async function forget(): Promise<void> {
  sessionToken = null;
  if (rememberedInVault) {
    rememberedInVault = false;
    // Only write when there is something to remove: each write to the
    // password manager may make the browser ask.
    await appVault.put(TOKEN, null).catch(() => {});
  }
  zoteroPluginStore.setState({
    remember: false,
    suggestions: [],
    suggestionProblem: '',
  });
}

async function refresh(token: string): Promise<void> {
  show({ state: 'checking' });
  const info = await zoteroPluginInfo(fetch, token);
  if (info.ok) {
    show({
      state: 'connected',
      zoteroVersion: info.zoteroVersion,
      pluginVersion: info.pluginVersion,
    });
    // An older plugin, or an older connection, has none to show.
    const r = await callPlugin(fetch, token, SUGGESTIONS_METHOD, {});
    if (r.ok) showSuggestions(r);
    return;
  }
  // Removed in Zotero: this token will never work again.
  if (info.failure === 'unpaired') await forget();
  show({ state: 'failed', failure: info.failure });
}

appVault.addEventListener('change', () =>
  zoteroPluginStore.setState({ how: appVault.how })
);

export const zoteroPluginActions = {
  /** When the section is first opened: is there a connection, and is it alive? */
  check(): Promise<void> {
    return (checking ??= (async () => {
      zoteroPluginStore.setState({ how: appVault.how });
      const saved = await appVault.get(TOKEN);
      rememberedInVault = saved !== null;
      if (!chose) zoteroPluginStore.setState({ remember: rememberedInVault });
      const token = sessionToken ?? saved;
      if (token) await refresh(token);
    })());
  },
  setRemember(remember: boolean) {
    chose = true;
    zoteroPluginStore.setState({ remember });
  },
  async connect(): Promise<void> {
    // Whether the vault holds an older token decides what is done with it.
    show({ state: 'checking' });
    await checking?.catch(() => {});
    if (zoteroPluginStore.getState().status.state === 'connected') return;
    const code = pairingCode(crypto.getRandomValues(new Uint32Array(1))[0]);
    show({ state: 'pairing', code });
    const paired = await pairWithZotero(fetch, code);
    if (!paired.ok) {
      show({ state: 'failed', failure: paired.failure });
      return;
    }
    sessionToken = paired.token;
    if (zoteroPluginStore.getState().remember)
      await appVault.put(TOKEN, paired.token).then(
        () => (rememberedInVault = true),
        // Refused (the user said no, or storage is blocked): the session
        // copy still works.
        () => zoteroPluginStore.setState({ remember: false })
      );
    else if (rememberedInVault) {
      rememberedInVault = false;
      await appVault.put(TOKEN, null).catch(() => {});
    }
    await refresh(paired.token);
  },
  /**
   * Search this computer's library through the plugin, if a connection has
   * been made (null: none, use another route). A search is the user's own
   * action, like opening the section.
   */
  async search(query: string): Promise<ZoteroSearch | null> {
    const token = sessionToken ?? (await savedTokenSilently());
    if (!token) return null;
    return searchViaPlugin(fetch, token, query);
  },
  /** One of the plugin's tools, for the assistant (ADR 0025). */
  async callTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<PluginResult> {
    const token = await tokenNow();
    if (!token) return NOT_CONNECTED;
    const r = await callPluginTool(fetch, token, name, args);
    if (r.ok && name.startsWith('suggest_')) void this.suggestions();
    return r;
  },
  /** The changes agents suggest, for the plugin section. */
  async suggestions(): Promise<void> {
    const token = await tokenNow();
    if (token)
      showSuggestions(await callPlugin(fetch, token, SUGGESTIONS_METHOD, {}));
  },
  /** The user's answer to one. */
  async decide(id: string, accept: boolean): Promise<void> {
    const token = await tokenNow();
    showSuggestions(
      token
        ? await callPlugin(fetch, token, DECIDE_METHOD, { id, accept })
        : NOT_CONNECTED
    );
  },
  /**
   * The user adds a work to their Zotero: a CSL-JSON record, with tags and
   * a collection by name (made if missing). `existed`: an item with its DOI
   * was there, so none was added. `message` is for the user.
   */
  async addItem(item: {
    csl: Record<string, unknown>;
    tags?: string[];
    collection?: string;
  }): Promise<
    { ok: true; key: string; existed: boolean } | { ok: false; message: string }
  > {
    const token = await tokenNow();
    const r = token
      ? await callPlugin(fetch, token, ADD_ITEM_METHOD, { ...item })
      : NOT_CONNECTED;
    return r.ok
      ? { ok: true, ...(r.result as { key: string; existed: boolean }) }
      : r;
  },
  /** Every zettel, for the Zettels view (ADR 0070). */
  async zettels(): Promise<PluginResult> {
    const token = await tokenNow();
    return token ? callPlugin(fetch, token, ZETTELS_METHOD, {}) : NOT_CONNECTED;
  },
  /** Every work in the library, and what is held on one (ADR 0070). */
  async library(): Promise<PluginResult> {
    const token = await tokenNow();
    return token ? callPlugin(fetch, token, LIBRARY_METHOD, {}) : NOT_CONNECTED;
  },
  async material(key: string): Promise<PluginResult> {
    const token = await tokenNow();
    return token
      ? callPlugin(fetch, token, MATERIAL_METHOD, { key })
      : NOT_CONNECTED;
  },
  /** The user turned down a zettel in the inbox: its note goes to the trash. */
  async rejectZettel(key: string): Promise<PluginResult> {
    const token = await tokenNow();
    return token
      ? callPlugin(fetch, token, REJECT_ZETTEL_METHOD, { key })
      : NOT_CONNECTED;
  },

  async disconnect(): Promise<void> {
    await forget();
    show({ state: 'idle' });
  },
};
