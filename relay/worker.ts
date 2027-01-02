/**
 * The relay on Cloudflare (ADR 0103): each room is a Durable Object, which
 * sleeps between messages and costs nothing while it does. All it decides
 * is in src/sync/room.ts; nothing is stored or logged.
 *
 *   npx wrangler deploy --config relay/wrangler.json
 *
 * No library: the few Cloudflare types used are declared here.
 */
import { ROOM, Room, TAG } from '../src/sync/room.ts';

interface ServerSocket {
  send(data: string | ArrayBuffer | Uint8Array): void;
  close(code: number, reason: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
interface State {
  acceptWebSocket(socket: ServerSocket): void;
  getWebSockets(): ServerSocket[];
}
interface Env {
  ROOMS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
  /** Sites that may use it, separated by spaces. */
  ORIGINS: string;
}
declare const WebSocketPair: new () => { 0: unknown; 1: ServerSocket };

interface Seat {
  tag: string;
  sent: number;
}

export class SyncRoom {
  private room = new Room<ServerSocket>();
  private state: State;

  constructor(state: State) {
    this.state = state;
    // Woken by a message: who was here is written on their sockets.
    for (const socket of state.getWebSockets()) {
      const seat = socket.deserializeAttachment() as Seat | null;
      if (seat) this.room.restore(seat.tag, socket, seat.sent);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const tag = new URL(request.url).searchParams.get('as') ?? '';
    const pair = new WebSocketPair();
    const socket = pair[1];
    this.state.acceptWebSocket(socket);
    if (this.room.join(tag, socket))
      socket.serializeAttachment({ tag, sent: 0 } satisfies Seat);
    return new Response(null, {
      status: 101,
      webSocket: pair[0],
    } as ResponseInit);
  }

  webSocketMessage(socket: ServerSocket, data: string | ArrayBuffer): void {
    const seat = socket.deserializeAttachment() as Seat | null;
    if (!seat) return;
    socket.serializeAttachment({ ...seat, sent: seat.sent + 1 });
    this.room.message(
      seat.tag,
      socket,
      typeof data === 'string' ? data : new Uint8Array(data)
    );
  }

  webSocketClose(socket: ServerSocket): void {
    const seat = socket.deserializeAttachment() as Seat | null;
    if (seat) this.room.leave(seat.tag, socket);
  }

  webSocketError(socket: ServerSocket): void {
    this.webSocketClose(socket);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const name = url.pathname.slice(1);
    if (!env.ORIGINS.split(' ').includes(request.headers.get('Origin') ?? ''))
      return new Response('Not for this site.', { status: 403 });
    if (request.headers.get('Upgrade') !== 'websocket')
      return new Response('Web sockets only.', { status: 426 });
    if (!ROOM.test(name) || !TAG.test(url.searchParams.get('as') ?? ''))
      return new Response('No such room.', { status: 404 });
    return env.ROOMS.get(env.ROOMS.idFromName(name)).fetch(request);
  },
};
