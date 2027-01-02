/**
 * A room on the relay (ADR 0103), joined again whenever the connection
 * drops. Browser wiring, covered by e2e.
 */

export interface MeetingEvents {
  /** The other device is in the room. */
  here: () => void;
  data: (bytes: Uint8Array) => void;
  /** The relay can or can't be reached. */
  reachable: (yes: boolean) => void;
}

const FIRST_WAIT = 1000;
const LONGEST_WAIT = 60_000;

export class Meeting {
  private socket: WebSocket | null = null;
  private wait = FIRST_WAIT;
  private timer = 0;
  private closed = false;
  private address: string;
  private events: MeetingEvents;

  constructor(relay: string, room: string, tag: string, events: MeetingEvents) {
    this.address = `${relay.replace(/\/$/, '')}/${room}?as=${tag}`;
    this.events = events;
    this.join();
  }

  send(bytes: Uint8Array): void {
    if (this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(new Uint8Array(bytes));
  }

  /** Try now rather than at the end of the wait: the page is back. */
  hurry(): void {
    if (this.socket || this.closed) return;
    this.wait = FIRST_WAIT;
    this.join();
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.socket?.close();
  }

  private join() {
    clearTimeout(this.timer);
    const socket = new WebSocket(this.address);
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    socket.addEventListener('open', () => {
      this.wait = FIRST_WAIT;
      this.events.reachable(true);
    });
    socket.addEventListener('message', ({ data }: MessageEvent) => {
      if (data === 'here') this.events.here();
      else if (data instanceof ArrayBuffer)
        this.events.data(new Uint8Array(data));
    });
    socket.addEventListener('close', () => {
      this.socket = null;
      if (this.closed) return;
      this.events.reachable(false);
      this.timer = window.setTimeout(() => this.join(), this.wait);
      this.wait = Math.min(this.wait * 2, LONGEST_WAIT);
    });
  }
}
