/**
 * The operating system's keychain, through the program each system has for
 * it (#105, ADR 0066), so the bridge still needs no dependencies: macOS's
 * `security`, libsecret's `secret-tool` on Linux, and Windows' Credential
 * Manager from Windows PowerShell. It holds one random key for each site,
 * which opens the secrets the app keeps in the browser.
 *
 * The key goes in on standard input: other users can read a command line.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

export type Run = (
  program: string,
  args: string[],
  input: string
) => Promise<{ code: number; out: string; err: string }>;

const NAME = 'LaTeX Emulator';
/** As it runs in commands, so nothing else may be in it. */
const ORIGIN = /^https?:\/\/[a-z0-9.-]+(?::\d+)?$/;

interface Store {
  /** Null when there is none; throws when it can't be asked. */
  read(site: string): Promise<string | null>;
  write(site: string, key: string): Promise<void>;
}

const failed = (what: string, err: string) =>
  new Error(`The keychain didn’t ${what}. ${err.trim()}`.trim());

function mac(run: Run): Store {
  return {
    async read(site) {
      const args = ['find-generic-password', '-s', NAME, '-a', site, '-w'];
      const r = await run('security', args, '');
      if (r.code === 0) return r.out.trim();
      // errSecItemNotFound.
      if (r.code === 44) return null;
      throw failed('answer', r.err);
    },
    async write(site, key) {
      // -i: commands on standard input.
      const command = `add-generic-password -U -s "${NAME}" -a "${site}" -w "${key}"\n`;
      const r = await run('security', ['-i'], command);
      if (r.code !== 0) throw failed('save the key', r.err);
    },
  };
}

function linux(run: Run): Store {
  const names = (site: string) => ['service', 'latex-emulator', 'site', site];
  return {
    async read(site) {
      const r = await run('secret-tool', ['lookup', ...names(site)], '');
      if (r.code === 0 && r.out.trim()) return r.out.trim();
      // Silence means there is none; a failure explains itself.
      if (!r.err.trim()) return null;
      throw failed('answer', r.err);
    },
    async write(site, key) {
      const args = ['store', `--label=${NAME}: ${site}`, ...names(site)];
      const r = await run('secret-tool', args, key);
      if (r.code !== 0) throw failed('save the key', r.err);
    },
  };
}

function windows(run: Run): Store {
  // Windows PowerShell 5.1, which every Windows has, can use WinRT classes.
  const powershell = (script: string, input: string) =>
    run(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      input
    );
  const open = `$ErrorActionPreference = 'Stop'
$null = [Windows.Security.Credentials.PasswordVault, Windows.Security.Credentials, ContentType = WindowsRuntime]
$vault = New-Object Windows.Security.Credentials.PasswordVault
`;
  return {
    async read(site) {
      const r = await powershell(
        `${open}$found = @($vault.RetrieveAll() | Where-Object { $_.Resource -eq '${NAME}' -and $_.UserName -eq '${site}' })
if ($found.Count -eq 0) { exit 3 }
$found[0].RetrievePassword()
[Console]::Out.Write($found[0].Password)`,
        ''
      );
      if (r.code === 0) return r.out.trim();
      if (r.code === 3) return null;
      throw failed('answer', r.err);
    },
    async write(site, key) {
      const r = await powershell(
        `${open}$key = [Console]::In.ReadToEnd().Trim()
$vault.Add((New-Object Windows.Security.Credentials.PasswordCredential('${NAME}', '${site}', $key)))`,
        key
      );
      if (r.code !== 0) throw failed('save the key', r.err);
    },
  };
}

export interface Keychain {
  /** A site's key in base64, made if asked; null when there is none. */
  key(origin: string, create: boolean): Promise<string | null>;
}

/** This system's keychain, or null where we know of none. */
export function keychain(
  platform: string = process.platform,
  run: Run = spawnRun,
  newKey: () => string = () => randomBytes(32).toString('base64')
): Keychain | null {
  const make = { darwin: mac, linux, win32: windows }[platform];
  if (!make) return null;
  const store = make(run);
  return {
    async key(origin, create) {
      if (!ORIGIN.test(origin)) throw new Error('Not an origin.');
      const there = await store.read(origin);
      if (there !== null || !create) return there;
      const key = newKey();
      await store.write(origin, key);
      // Secrets are about to depend on it.
      if ((await store.read(origin)) !== key)
        throw new Error('The keychain didn’t keep the key.');
      return key;
    },
  };
}

const spawnRun: Run = (program, args, input) =>
  new Promise((resolve, reject) => {
    const child = spawn(program, args, { windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (t: string) => (out += t));
    child.stderr.setEncoding('utf8').on('data', (t: string) => (err += t));
    child.on('error', (e: NodeJS.ErrnoException) =>
      reject(
        e.code === 'ENOENT'
          ? new Error(
              program === 'secret-tool'
                ? 'Install secret-tool first (the package libsecret-tools).'
                : `${program} isn’t on this computer.`
            )
          : e
      )
    );
    child.on('close', (code) => resolve({ code: code ?? 1, out, err }));
    // A program that ends without reading is reported by its exit code.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
