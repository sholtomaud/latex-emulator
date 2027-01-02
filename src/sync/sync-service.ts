/**
 * Paired devices in the browser (ADR 0103): shows and takes pairing codes,
 * keeps a connection to each device while the app is open, and hands what
 * arrives to the replica. Browser wiring, covered by e2e.
 */
import { changes } from '../changes/changes-service.ts';
import { comments } from '../comments/comments-service.ts';
import { keepsNothing, policy } from '../policy/policy-service.ts';
import { SyncDb } from '../storage/sync-db.ts';
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import { imageStore } from '../store/image-store.ts';
import { SAMPLE_DOCUMENT } from '../store/sample-document.ts';
import { syncStore } from '../store/sync-store.ts';
import { uiStore } from '../store/ui-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { debounce } from '../util/debounce.ts';
import { siteUrl } from '../util/site.ts';
import { syncParts } from '../workspace/workspace-service.ts';
import { deletions } from './deletions.ts';
import { codeChannel, codeLink, newCode, readCode } from './keys.ts';
import { Link, tagOf } from './link.ts';
import type { LinkStatus } from './link.ts';
import { localDocuments } from './local-documents.ts';
import { Meeting } from './meeting.ts';
import { Guest, Host, deviceName } from './pairing.ts';
import type { Me, PairedDevice } from './pairing.ts';
import { qrCode } from './qr.ts';
import { relayAddress } from './relay-address.ts';
import { Replica } from './replica.ts';

/** A code not used by then is no longer good. */
const CODE_MS = 10 * 60 * 1000;
/** The other device should answer well within this. */
const JOIN_MS = 30_000;
/** After a pause this long, what was typed is sent. */
const PAUSE_MS = 1000;
/** Without the lock for this long, another tab has it. */
const GRACE_MS = 2000;

const relay = relayAddress();
let db: SyncDb | null = null;
let me: Me | null = null;
let replica: Replica | null = null;
const links = new Map<string, Link>();
let meeting: Meeting | null = null;
let codeTimer = 0;
/** This tab is the one that syncs: two would answer each other. */
let leading = false;
/** Whether it is, isn't known yet: a code opened by now waits. */
let asking = true;
/** Paired here as the guest: its untouched example can go. */
let joined = false;

const say = (status: string) => syncStore.setState({ status });

function show(id: string, status: LinkStatus) {
  syncStore.setState({
    devices: syncStore
      .getState()
      .devices.map((d) => (d.id === id ? { ...d, status } : d)),
  });
}

function connect(device: PairedDevice) {
  if (!leading || links.has(device.id)) return;
  links.set(
    device.id,
    new Link(relay, me!, device, {
      status: (s) => show(device.id, s),
      open: (send) => {
        void tellDeletions().then(() => replica?.connect(device.id, send));
      },
      message: (m) => void replica?.receive(device.id, m),
      close: () => replica?.disconnect(device.id),
    })
  );
}

async function add(device: PairedDevice) {
  await db!.putDevice(device);
  links.get(device.id)?.close();
  links.delete(device.id);
  const { id, name } = device;
  syncStore.setState({
    devices: [
      ...syncStore.getState().devices.filter((d) => d.id !== id),
      { id, name, status: 'connecting' },
    ],
    pairing: null,
    status: `Paired with ${name}.`,
  });
  connect(device);
}

/** Tell the replica what was deleted, in this tab or another. */
async function tellDeletions() {
  for (const doc of (await db?.deletedDocs()) ?? []) {
    await replica!.deleted(doc);
    await db!.clearDeleted(doc);
  }
}

const sendLater = debounce(() => {
  if (leading && links.size && !uiStore.getState().readOnly)
    void tellDeletions().then(() => replica?.changed());
}, PAUSE_MS);

/** A new device starts with the app's example, which nobody wrote. */
const tidy = debounce(async () => {
  const parts = syncParts();
  if (!joined || !parts) return;
  const docs = await parts.repo.list();
  const examples = docs.filter((d) => d.source === SAMPLE_DOCUMENT);
  if (!examples.length || examples.length === docs.length) return;
  joined = false;
  for (const { id } of examples)
    if (!(await parts.repo.listVersions(id)).length)
      await parts.workspace.delete(id);
}, 500);

function stopPairing() {
  clearTimeout(codeTimer);
  meeting?.close();
  meeting = null;
}

export const syncActions = {
  /** Show a code for another device to scan. */
  async showCode(): Promise<void> {
    if (!me) return;
    stopPairing();
    const code = newCode();
    const channel = await codeChannel(code);
    const host = new Host({
      code,
      channel,
      me,
      send: (bytes) => meeting?.send(bytes),
    });
    const link = codeLink(siteUrl(), code);
    syncStore.setState({
      pairing: { link, squares: qrCode(link) },
      status: '',
    });
    meeting = new Meeting(
      relay,
      channel.room,
      await tagOf(channel.room, me.id),
      {
        here: () => {},
        data: (bytes) =>
          void host.receive(bytes).then(async (device) => {
            if (!device) return;
            // The code is used up. Stay a little, in case our answer was lost.
            const room = meeting;
            clearTimeout(codeTimer);
            setTimeout(() => {
              room?.close();
              if (meeting === room) meeting = null;
            }, JOIN_MS);
            await add(device);
          }),
        reachable: (yes) =>
          say(yes ? '' : 'The pairing service can’t be reached. Trying again…'),
      }
    );
    codeTimer = window.setTimeout(() => {
      syncActions.cancel();
      say('That code has run out. Show a new one.');
    }, CODE_MS);
  },

  /** Use a code, or its link, from another device. */
  async join(text: string): Promise<void> {
    const code = readCode(text);
    if (!me) return;
    if (!code) return say('That isn’t a pairing link.');
    stopPairing();
    syncStore.setState({ pairing: 'joining', status: 'Pairing…' });
    const channel = await codeChannel(code);
    const guest = new Guest({
      code,
      channel,
      me,
      send: (bytes) => meeting?.send(bytes),
    });
    meeting = new Meeting(
      relay,
      channel.room,
      await tagOf(channel.room, me.id),
      {
        here: () => void guest.join(),
        data: (bytes) =>
          void guest.receive(bytes).then(async (device) => {
            if (!device) return;
            stopPairing();
            joined = true;
            await add(device);
          }),
        reachable: () => {},
      }
    );
    codeTimer = window.setTimeout(() => {
      syncActions.cancel();
      say(
        'The other device didn’t answer. Show a new code there, keep it open, and try again.'
      );
    }, JOIN_MS);
  },

  cancel(): void {
    stopPairing();
    syncStore.setState({ pairing: null, status: '' });
  },

  /** Stop syncing with a device. Both keep the documents they have. */
  async remove(id: string): Promise<void> {
    links.get(id)?.close();
    links.delete(id);
    await db?.removeDevice(id);
    await replica?.forget(id);
    syncStore.setState({
      devices: syncStore.getState().devices.filter((d) => d.id !== id),
      status: 'Removed. Both devices keep the documents they have.',
    });
  },
};

/** A pairing link opened here: take its code out of the address at once. */
function codeInAddress(): string | null {
  const code = readCode(window.location.hash);
  if (code)
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search
    );
  return code;
}

async function useAddress() {
  if (asking) return;
  const code = codeInAddress();
  if (!code) return;
  uiStore.setState({ explorerOpen: true, sideView: 'storage' });
  if (leading) await syncActions.join(code);
  else say('Use the pairing link in the tab that is already open.');
}

/** Once the documents are open. */
export async function startSync(): Promise<void> {
  // A private copy connects only where its policy says (ADR 0065), which a
  // direct connection would get round; a tab that keeps nothing has no
  // place for what would come.
  if (!relay || keepsNothing || policy) return;
  try {
    db = await SyncDb.open();
    me = {
      id: await db.myId(),
      name: deviceName(navigator.userAgent, navigator.maxTouchPoints > 1),
    };
  } catch (error) {
    console.warn('Pairing needs storage that is not available.', error);
    return;
  }
  const devices = await db.devices();
  syncStore.setState({
    available: true,
    devices: devices.map(({ id, name }) => ({ id, name, status: 'away' })),
  });
  deletions.addEventListener('deleted', ((e: CustomEvent<string>) => {
    void db!.noteDeleted(e.detail).then(sendLater);
  }) as EventListener);
  window.addEventListener('hashchange', () => void useAddress());

  const lead = async () => {
    leading = true;
    replica = new Replica({
      local: localDocuments,
      store: db!,
      now: () => Date.now(),
      name: me!.name,
      devices: () => syncStore.getState().devices.map((d) => d.id),
      received: () => tidy(),
      failed: (error) => {
        console.error('Syncing failed.', error);
        say(
          'Something went wrong while syncing. Reload the page to try again.'
        );
      },
    });
    for (const device of await db!.devices()) connect(device);
    for (const store of [
      documentStore,
      workspaceStore,
      bibStore,
      imageStore,
      comments.store,
      changes.store,
    ])
      store.addEventListener('change', sendLater);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible')
        for (const link of links.values()) link.hurry();
    });
    // Say so when this page goes, rather than leave the others to find out.
    window.addEventListener('pagehide', () => {
      for (const link of links.values()) link.close();
      links.clear();
    });
    window.addEventListener('pageshow', (e) => {
      if (e.persisted)
        void db!.devices().then((all) => all.forEach((d) => connect(d)));
    });
    asking = false;
    await useAddress();
  };
  // Only one tab syncs; another takes over when it closes. A page just
  // left or reloaded holds the lock a moment longer: that isn't a tab.
  const other = setTimeout(() => {
    say('Another tab is keeping your devices in step.');
    asking = false;
    void useAddress();
  }, GRACE_MS);
  void navigator.locks.request('latex-emulator-sync', async () => {
    clearTimeout(other);
    if (!asking) say('');
    await lead();
    return new Promise<never>(() => {});
  });
}
