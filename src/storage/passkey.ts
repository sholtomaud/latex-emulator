/**
 * A passkey as the vault's key (#105, ADR 0066): WebAuthn's PRF extension
 * gives the same 32 bytes for the same input, and only after the user has
 * unlocked the passkey (fingerprint, face or PIN). There is no server, so
 * nothing checks a signature: only the PRF's answer is used. Browser
 * wiring, covered by e2e with Chromium's virtual authenticator.
 */
import { KeyUnavailable } from './wrapped-vault.ts';
import type { KeySource } from './wrapped-vault.ts';

/** Fixed: another input would give another key. Never change it. */
const INPUT = new TextEncoder().encode('latex-emulator vault passkey 1');

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** The PRF's answer, in a new credential or a used one. */
function answer(c: Credential | null): Uint8Array<ArrayBuffer> | null {
  const first = (c as PublicKeyCredential | null)?.getClientExtensionResults()
    .prf?.results?.first;
  if (!first) return null;
  return new Uint8Array(
    first instanceof ArrayBuffer
      ? first.slice(0)
      : first.buffer.slice(
          first.byteOffset,
          first.byteOffset + first.byteLength
        )
  ) as Uint8Array<ArrayBuffer>;
}

/** Whether to offer it. The device may still turn out unable. */
export async function passkeysWork(): Promise<boolean> {
  if (!globalThis.PublicKeyCredential || !window.isSecureContext) return false;
  const can = await PublicKeyCredential.getClientCapabilities?.().catch(
    () => null
  );
  return can?.['extension:prf'] !== false;
}

async function use(id: string): Promise<Uint8Array<ArrayBuffer>> {
  let used: Credential | null;
  try {
    used = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        allowCredentials: [
          { type: 'public-key', id: Uint8Array.fromBase64(id) },
        ],
        userVerification: 'required',
        extensions: { prf: { eval: { first: INPUT } } },
      },
    });
  } catch {
    throw new KeyUnavailable(
      'The passkey wasn’t used, so the keys stay locked.'
    );
  }
  const secret = answer(used);
  if (!secret)
    throw new KeyUnavailable(
      'This passkey can’t protect keys here. Try another browser, or keep them another way.'
    );
  return secret;
}

export const passkeySource: KeySource = {
  async create() {
    let made: PublicKeyCredential | null;
    try {
      made = (await navigator.credentials.create({
        publicKey: {
          challenge: random(32),
          rp: { name: 'LaTeX Emulator' },
          user: {
            id: random(16),
            name: 'Saved keys',
            displayName: 'LaTeX Emulator: saved keys',
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
          ],
          authenticatorSelection: {
            residentKey: 'preferred',
            userVerification: 'required',
          },
          extensions: { prf: { eval: { first: INPUT } } },
        },
      })) as PublicKeyCredential | null;
    } catch {
      made = null;
    }
    if (!made) throw new KeyUnavailable('No passkey was made.');
    const id = new Uint8Array(made.rawId).toBase64();
    // Some devices answer only when the passkey is used, not when made.
    return { id, secret: answer(made) ?? (await use(id)) };
  },
  get: use,
};
