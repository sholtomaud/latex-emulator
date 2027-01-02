/**
 * The relay's whole job (ADR 0103): two devices that know a room's name
 * each hear when the other is there, and what it says. It can't read what
 * it passes on, and keeps nothing. Pure: relay/worker.ts runs it on
 * Cloudflare, and the tests run it in memory.
 */

export interface Socket {
  send(data: string | Uint8Array): void;
  close(code: number, reason: string): void;
}

/** Enough to arrange a connection, and far too little to send documents. */
export const MAX_MESSAGE = 64 * 1024;
export const MAX_MESSAGES = 500;

export const ROOM = /^[0-9a-f]{32}$/;
/** A device's name for itself in a room, so that it can come back. */
export const TAG = /^[0-9a-f]{32}$/;

export class Room<S extends Socket> {
  private members = new Map<string, { socket: S; sent: number }>();

  /** Who is here already: after the relay has slept. */
  restore(tag: string, socket: S, sent = 0): void {
    this.members.set(tag, { socket, sent });
  }

  join(tag: string, socket: S): boolean {
    const before = this.members.get(tag);
    if (!before && this.members.size >= 2) {
      socket.close(4001, 'This room is full.');
      return false;
    }
    this.members.set(tag, { socket, sent: 0 });
    before?.socket.close(4000, 'Joined again.');
    const other = this.other(tag);
    if (other) {
      other.socket.send('here');
      socket.send('here');
    }
    return true;
  }

  message(tag: string, socket: S, data: string | Uint8Array): void {
    const member = this.members.get(tag);
    if (member?.socket !== socket) return;
    member.sent++;
    if (
      typeof data === 'string' ||
      data.length > MAX_MESSAGE ||
      member.sent > MAX_MESSAGES
    ) {
      socket.close(4002, 'More than this relay carries.');
      this.leave(tag, socket);
      return;
    }
    this.other(tag)?.socket.send(data);
  }

  leave(tag: string, socket: S): void {
    if (this.members.get(tag)?.socket !== socket) return;
    this.members.delete(tag);
    for (const { socket: s } of this.members.values()) s.send('gone');
  }

  private other(tag: string) {
    for (const [t, m] of this.members) if (t !== tag) return m;
    return undefined;
  }
}
