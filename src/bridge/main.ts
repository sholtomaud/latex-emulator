/**
 * The bridge as a program (ADR 0055): HTTP on this computer only, and what
 * it remembers in a file only its user can read. Runs in Node, with no
 * dependencies.
 */
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { keychain as systemKeychain } from './keychain.ts';
import { createBridge } from './server.ts';
import type { BridgeDeps, BridgeState } from './server.ts';

/** The published site, and the app run from a checkout. */
export const ORIGINS = [
  'https://sholtomaud.github.io',
  'http://localhost:5173',
  'http://localhost:3000',
];
/** A project with its figures, exported, fits. */
const MAX_BODY = 32 * 1024 * 1024;

export function readState(file: string): BridgeState {
  try {
    const { apps, agents } = JSON.parse(
      fs.readFileSync(file, 'utf8')
    ) as BridgeState;
    if (Array.isArray(apps) && Array.isArray(agents)) return { apps, agents };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new Error(
        `Can't read ${file}. Fix it, or delete it to start over.`,
        {
          cause: e,
        }
      );
  }
  return { apps: [], agents: [] };
}

export function writeState(file: string, state: BridgeState) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const next = `${file}.new`;
  fs.writeFileSync(next, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(next, file);
}

export interface StartOptions {
  file: string;
  port: number;
  say: BridgeDeps['say'];
  origins?: readonly string[];
  waits?: BridgeDeps['waits'];
  keychain?: BridgeDeps['keychain'];
}

/** Listen on 127.0.0.1, and show a pairing code. */
export async function start({
  file,
  port,
  say,
  origins = ORIGINS,
  waits,
  keychain = systemKeychain(),
}: StartOptions): Promise<{ port: number; close(): Promise<void> }> {
  const bridge = createBridge({
    state: readState(file),
    save: (state) => writeState(file, state),
    port: () => (server.address() as AddressInfo).port,
    origins,
    say,
    waits,
    keychain,
  });
  const server = http.createServer(async (req, res) => {
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > MAX_BODY) {
          res.writeHead(413, { Connection: 'close' }).end();
          return;
        }
        chunks.push(chunk);
      }
      const { status, headers, body } = await bridge.handle({
        method: req.method ?? '',
        path: (req.url ?? '').split('?')[0],
        headers: req.headers as Record<string, string | undefined>,
        body: Buffer.concat(chunks).toString('utf8'),
        signal: gone.signal,
      });
      if (!gone.signal.aborted) res.writeHead(status, headers).end(body);
    } catch (e) {
      say(`Failed: ${e instanceof Error ? e.message : String(e)}`);
      if (!res.headersSent) res.writeHead(500).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  bridge.showCode();
  return {
    port: (server.address() as AddressInfo).port,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
