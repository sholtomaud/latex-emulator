/**
 * The connection to one paired device (ADR 0103): the two meet in a room
 * on the relay, agree there on a direct WebRTC connection, and then talk
 * without it. Everything is sealed with the link's own secret as well, so
 * neither the relay nor the network between can read or forge any of it.
 * Browser wiring, covered by e2e.
 */
import { Assembler, pack, pieces, unpack } from './frames.ts';
import { channelOf } from './keys.ts';
import type { Channel } from './keys.ts';
import { Meeting } from './meeting.ts';
import type { Me, PairedDevice } from './pairing.ts';

/** Finds a device's address on the internet; it sees no message. */
const STUN = 'stun:stun.cloudflare.com:3478';
/** Addresses found after this long aren't waited for. */
const GATHER_MS = 3000;
const CONNECT_MS = 20_000;
const RETRY_MS = 30_000;
/** Wait for the network when this much is queued. */
const QUEUE = 1024 * 1024;

export type LinkStatus =
  | 'away'
  | 'connecting'
  | 'connected'
  /** Both are there, but no direct way between them was found. */
  | 'blocked'
  | 'unreachable';

export interface LinkEvents {
  status: (s: LinkStatus) => void;
  open: (send: (message: unknown) => void) => void;
  message: (message: unknown) => void;
  close: () => void;
}

/** A room's name for a device: the same each time it comes back. */
export async function tagOf(room: string, id: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${room} ${id}`)
  );
  return Array.from(new Uint8Array(digest).subarray(0, 16), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

export class Link {
  private meeting: Meeting | null = null;
  private channel: Channel | null = null;
  private pc: RTCPeerConnection | null = null;
  private timer = 0;
  private opened = false;
  private closed = false;
  private signals = Promise.resolve();
  private me: Me;
  private device: PairedDevice;
  private events: LinkEvents;

  constructor(relay: string, me: Me, device: PairedDevice, events: LinkEvents) {
    this.me = me;
    this.device = device;
    this.events = events;
    void this.start(relay);
  }

  hurry(): void {
    this.meeting?.hurry();
  }

  close(): void {
    this.closed = true;
    this.meeting?.close();
    this.hangUp();
  }

  private async start(relay: string) {
    const channel = await channelOf(this.device.secret);
    const tag = await tagOf(channel.room, this.me.id);
    if (this.closed) return;
    this.channel = channel;
    this.meeting = new Meeting(relay, channel.room, tag, {
      here: () => this.meet(),
      data: (bytes) => {
        this.signals = this.signals
          .then(() => this.signal(bytes))
          .catch((e) => console.warn('Pairing signal failed.', e));
      },
      reachable: (yes) => {
        if (!this.opened) this.events.status(yes ? 'away' : 'unreachable');
      },
    });
  }

  /** Both are in the room: one of them, always the same, calls. */
  private meet() {
    if (this.closed) return;
    this.hangUp();
    this.events.status('connecting');
    this.expect();
    if (this.me.id < this.device.id)
      this.signals = this.signals
        .then(() => this.call())
        .catch((e) => console.warn('Calling failed.', e));
  }

  private expect() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      if (this.opened || this.closed) return;
      this.hangUp();
      this.events.status('blocked');
      this.timer = window.setTimeout(() => this.meet(), RETRY_MS);
    }, CONNECT_MS);
  }

  private async call() {
    const pc = this.dial();
    this.use(pc, pc.createDataChannel('sync'));
    await pc.setLocalDescription();
    await this.say(pc);
  }

  private async signal(bytes: Uint8Array) {
    const m = (await unpack(this.channel!, this.device.id, bytes)) as {
      type?: unknown;
      sdp?: unknown;
    } | null;
    if (!m || typeof m.sdp !== 'string' || this.closed) return;
    if (m.type === 'offer') {
      this.hangUp();
      this.events.status('connecting');
      this.expect();
      const pc = this.dial();
      pc.addEventListener('datachannel', (e) => this.use(pc, e.channel));
      await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
      await pc.setLocalDescription();
      await this.say(pc);
    } else if (
      m.type === 'answer' &&
      this.pc?.signalingState === 'have-local-offer'
    )
      await this.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp });
  }

  private dial(): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: STUN }] });
    this.pc = pc;
    pc.addEventListener('connectionstatechange', () => {
      if (pc === this.pc && pc.connectionState === 'failed') this.lost();
    });
    return pc;
  }

  /** Send our description once it has our addresses in it. */
  private async say(pc: RTCPeerConnection) {
    if (pc.iceGatheringState !== 'complete')
      await new Promise<void>((resolve) => {
        setTimeout(resolve, GATHER_MS);
        pc.addEventListener('icegatheringstatechange', () => {
          if (pc.iceGatheringState === 'complete') resolve();
        });
      });
    if (pc !== this.pc || !pc.localDescription) return;
    const { type, sdp } = pc.localDescription;
    this.meeting?.send(await pack(this.channel!, this.me.id, { type, sdp }));
  }

  private use(pc: RTCPeerConnection, dc: RTCDataChannel) {
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = QUEUE / 2;
    const assembler = new Assembler();
    let sending = Promise.resolve();
    let reading = Promise.resolve();
    const send = (message: unknown) => {
      sending = sending
        .then(async () => {
          const bytes = await pack(this.channel!, this.me.id, message);
          for (const piece of pieces(bytes)) {
            if (dc.readyState !== 'open') return;
            if (dc.bufferedAmount > QUEUE)
              await new Promise<void>((resolve) => {
                dc.addEventListener('bufferedamountlow', () => resolve(), {
                  once: true,
                });
                dc.addEventListener('close', () => resolve(), { once: true });
              });
            if (dc.readyState === 'open') dc.send(piece);
          }
        })
        .catch((e) => console.warn('Sending failed.', e));
    };
    const open = () => {
      if (pc !== this.pc || this.opened) return;
      this.opened = true;
      clearTimeout(this.timer);
      this.events.status('connected');
      this.events.open(send);
    };
    dc.addEventListener('open', open);
    dc.addEventListener('message', ({ data }: MessageEvent<ArrayBuffer>) => {
      const whole = assembler.take(new Uint8Array(data));
      if (!whole) return;
      reading = reading.then(async () => {
        const m = await unpack(this.channel!, this.device.id, whole);
        if (m !== null && pc === this.pc) this.events.message(m);
      });
    });
    dc.addEventListener('close', () => {
      if (pc === this.pc) this.lost();
    });
    if (dc.readyState === 'open') open();
  }

  /** The direct connection ended: meet again if the other is still there. */
  private lost() {
    this.hangUp();
    if (this.closed) return;
    this.events.status('away');
    this.timer = window.setTimeout(() => {
      if (this.me.id < this.device.id) this.meet();
    }, 2000);
  }

  private hangUp() {
    clearTimeout(this.timer);
    const { pc } = this;
    this.pc = null;
    pc?.close();
    if (this.opened) {
      this.opened = false;
      this.events.close();
    }
  }
}
