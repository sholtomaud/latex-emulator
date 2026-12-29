/**
 * Agents on this computer (ADR 0055): the connection to the local bridge,
 * and where its token is kept: for the session, or in the vault if the
 * user ticks Remember. Nothing reaches 127.0.0.1 before the user connects
 * or, having asked to be remembered, opens the app again.
 */
import { BridgeClient } from '../bridge/client.ts';
import type { BridgeStatus, PairFailure } from '../bridge/client.ts';
import { MCP_PATH, bridgeUrl } from '../bridge/protocol.ts';
import { Store } from '../core/store.ts';
import { appVault, bridgeToken, keychainLink } from '../storage/app-vault.ts';
import type { VaultKind } from '../storage/app-vault.ts';
import type { VaultBackend } from '../storage/vault.ts';
import { BROWSER } from './agents.ts';
import { agents } from './agents-service.ts';

export interface BridgeState {
  status: BridgeStatus;
  /** Why pairing failed, until the next try. */
  failure: PairFailure | null;
  remember: boolean;
  /** Where Remember keeps it; null: it can't. */
  how: VaultBackend['kind'] | null;
}

const TOKEN = 'bridge-token';

export const bridgeStore = new Store<BridgeState>({
  status: { state: 'off' },
  failure: null,
  remember: false,
  how: appVault.how,
});

let inVault = false;
const keep = async (token: string | null) => {
  if (token === null && !inVault) return;
  if (appVault.how === 'keychain') await bridgeToken.put(token);
  else await appVault.put(TOKEN, token);
  inVault = token !== null;
};

const client = new BridgeClient({
  fetch: (...args) => fetch(...args),
  tab: crypto.randomUUID(),
  call: (agentId, name, args) => agents.call(agentId, name, args),
  now: () => Date.now(),
  status(status) {
    bridgeStore.setState({ status });
    // This token will never work again.
    if (status.state === 'forgotten') void keep(null).catch(() => {});
  },
});

const isOff = () =>
  ['off', 'forgotten'].includes(bridgeStore.getState().status.state);

function useRemembered(token: string | null | undefined) {
  if (!token) return;
  inVault = true;
  bridgeStore.setState({ remember: true });
  if (isOff()) client.connect(token);
}

window.addEventListener('focus', () => client.touch());

keychainLink.key = (create) => client.keychainKey(create);

const remembered = () =>
  appVault.how === 'keychain' ? bridgeToken.get() : appVault.get(TOKEN);

// Encrypted storage reads silently. The password manager or a passkey may
// ask the user, so those are read only when they ask for their saved keys.
if (!appVault.asks) void remembered().then(useRemembered, () => {});

appVault.addEventListener('change', () =>
  bridgeStore.setState({ how: appVault.how })
);

export const bridge = {
  /** The vault has just been read for the assistant's keys. */
  async check(): Promise<void> {
    if (isOff()) useRemembered(await remembered().catch(() => null));
  },
  /**
   * Before the secrets move behind the keychain, or back: keep this
   * connection where it can be read without it.
   */
  async readyFor(kind: VaultKind): Promise<void> {
    const token = client.connectedWith;
    if (kind !== 'keychain' || !token) return;
    await bridgeToken.put(token);
    inVault = true;
    bridgeStore.setState({ remember: true });
  },
  /** The secrets have left the keychain: the token goes with the others. */
  async leftKeychain(): Promise<void> {
    const token = await bridgeToken.get();
    if (!token) return;
    await appVault.put(TOKEN, token);
    await bridgeToken.put(null);
  },
  setRemember: (remember: boolean) => bridgeStore.setState({ remember }),
  async connect(code: string): Promise<void> {
    bridgeStore.setState({ failure: null });
    const known = agents.store
      .getState()
      .agents.map((a) => a.id)
      .filter((id) => id !== BROWSER);
    const paired = await client.pair(code, known);
    if (!paired.ok) {
      bridgeStore.setState({ failure: paired.why });
      return;
    }
    client.connect(paired.token);
    await keep(bridgeStore.getState().remember ? paired.token : null).catch(
      // Refused or blocked: this session's copy still works.
      () => bridgeStore.setState({ remember: false })
    );
  },
  async disconnect(): Promise<void> {
    client.disconnect();
    await keep(null).catch(() => {});
    bridgeStore.setState({ remember: false });
  },
  /** A new agent and how to reach the app from it; null: no bridge. */
  async addAgent(name: string): Promise<{ url: string; token: string } | null> {
    const made = await client.addAgent(name);
    if (!made) return null;
    await agents.add(name, made.id);
    return { url: bridgeUrl(MCP_PATH), token: made.token };
  },
  async removeAgent(id: string): Promise<void> {
    await agents.remove(id);
    await client.removeAgent(id);
  },
};
