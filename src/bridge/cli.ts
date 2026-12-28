/** `node latex-emulator-bridge.mjs`: what the author runs (ADR 0055). */
import os from 'node:os';
import path from 'node:path';
import { start } from './main.ts';
import { BRIDGE_PORT, BRIDGE_VERSION } from './protocol.ts';

const config =
  process.platform === 'win32'
    ? (process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'))
    : (process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'));

try {
  console.log(
    `LaTeX Emulator bridge ${BRIDGE_VERSION}. Leave this open while agents work; Ctrl+C stops it.`
  );
  await start({
    file: path.join(config, 'latex-emulator', 'bridge.json'),
    port: BRIDGE_PORT,
    say: (text) => console.log(text),
  });
} catch (e) {
  const { code, message } = e as NodeJS.ErrnoException;
  console.error(
    code === 'EADDRINUSE'
      ? `Port ${BRIDGE_PORT} is in use. Is the bridge already running?`
      : message
  );
  process.exitCode = 1;
}
