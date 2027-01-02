import type { BrowserContext } from '@playwright/test';
import { Room } from '../../src/sync/room.ts';
import type { Socket } from '../../src/sync/room.ts';

/**
 * The relay (ADR 0103) inside the test: the same rooms as relay/worker.ts,
 * answering the app's web sockets, so no test needs a server.
 */
export class TestRelay {
  /** Everything that passed through. */
  readonly seen: Uint8Array[] = [];
  private rooms = new Map<string, Room<Socket>>();

  async serve(context: BrowserContext) {
    await context.addInitScript(() =>
      localStorage.setItem('latex-emulator:sync-relay', 'ws://localhost:9')
    );
    await context.routeWebSocket(/^ws:\/\/localhost:9\//, (ws) => {
      const url = new URL(ws.url());
      const name = url.pathname.slice(1);
      const tag = url.searchParams.get('as')!;
      const room = this.rooms.get(name) ?? new Room<Socket>();
      this.rooms.set(name, room);
      const socket: Socket = {
        send: (data) =>
          ws.send(typeof data === 'string' ? data : Buffer.from(data)),
        close: (code, reason) => void ws.close({ code, reason }),
      };
      ws.onMessage((data) => {
        if (typeof data !== 'string') this.seen.push(data);
        room.message(tag, socket, data);
      });
      ws.onClose(() => room.leave(tag, socket));
      room.join(tag, socket);
    });
  }
}
