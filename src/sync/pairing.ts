/**
 * Pairing two devices (ADR 0103): the one showing the QR code is the host,
 * the one that opened its link the guest. Each sends its half of the
 * link's secret, sealed with the code's. A code pairs one device. Pure over
 * the room they meet in.
 */
import { pack, unpack } from './frames.ts';
import { newHalf } from './keys.ts';
import type { Channel, Half } from './keys.ts';

export interface Me {
  id: string;
  name: string;
}

export interface PairedDevice extends Me {
  secret: CryptoKey;
}

interface Hello extends Me {
  key: string;
}

const ID = /^[0-9a-f-]{36}$/;
function hello(v: unknown): Hello | null {
  if (typeof v !== 'object' || v === null) return null;
  const { id, name, key } = v as Record<string, unknown>;
  if (typeof id !== 'string' || !ID.test(id)) return null;
  if (typeof name !== 'string' || typeof key !== 'string') return null;
  return { id, name: name.slice(0, 60), key };
}

abstract class Side {
  protected half: Promise<Half> = newHalf();
  protected code: string;
  protected channel: Channel;
  protected me: Me;
  protected send: (bytes: Uint8Array) => void;

  constructor(o: {
    code: string;
    channel: Channel;
    me: Me;
    send: (bytes: Uint8Array) => void;
  }) {
    this.code = o.code;
    this.channel = o.channel;
    this.me = o.me;
    this.send = o.send;
  }

  protected async greet(as: 'host' | 'guest') {
    const { publicKey: key } = await this.half;
    this.send(await pack(this.channel, as, { ...this.me, key }));
  }

  protected async finish(h: Hello): Promise<PairedDevice | null> {
    const secret = await (await this.half).finish(this.code, h.key);
    return secret && { id: h.id, name: h.name, secret };
  }
}

export class Host extends Side {
  private guest: string | null = null;

  /** The new device, the first time it is heard. */
  async receive(bytes: Uint8Array): Promise<PairedDevice | null> {
    const h = hello(await unpack(this.channel, 'guest', bytes));
    if (!h || h.id === this.me.id) return null;
    const first = this.guest === null;
    // Our answer may have been lost: the same guest may ask again.
    if (!first && this.guest !== h.id + h.key) return null;
    this.guest = h.id + h.key;
    const device = await this.finish(h);
    if (!device) {
      this.guest = null;
      return null;
    }
    await this.greet('host');
    return first ? device : null;
  }
}

export class Guest extends Side {
  /** The host is there. */
  join(): Promise<void> {
    return this.greet('guest');
  }

  async receive(bytes: Uint8Array): Promise<PairedDevice | null> {
    const h = hello(await unpack(this.channel, 'host', bytes));
    return h && this.finish(h);
  }
}

/** What to call this device, from what the browser says of it. */
export function deviceName(agent: string, touch = false): string {
  if (/iPhone/.test(agent)) return 'iPhone';
  // An iPad says it is a Mac, but a Mac has no touch screen.
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && touch)) return 'iPad';
  if (/Android/.test(agent))
    return /Mobile/.test(agent) ? 'Android phone' : 'Android tablet';
  if (/Macintosh/.test(agent)) return 'Mac';
  if (/Windows/.test(agent)) return 'Windows computer';
  if (/CrOS/.test(agent)) return 'Chromebook';
  return /Linux/.test(agent) ? 'Linux computer' : 'Another device';
}
