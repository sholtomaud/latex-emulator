/**
 * The secrets two paired devices share (ADR 0103). The QR code holds a
 * random secret for one pairing; each device adds a key made for it, and
 * both arrive at the link's own secret. So a picture of the code is of no
 * use afterwards, and the code's secret, which never travels, protects the
 * exchange even from someone who can break its public keys later.
 */

const utf8 = (s: string) => new TextEncoder().encode(s);

export function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** A secret other keys are made from; the browser won't give it back. */
const baseKey = (secret: Uint8Array<ArrayBuffer>) =>
  crypto.subtle.importKey('raw', secret, 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ]);

const hkdf = (purpose: string) => ({
  name: 'HKDF',
  hash: 'SHA-256',
  salt: new Uint8Array(32),
  info: utf8(`latex-emulator sync 1 ${purpose}`),
});

/** What a secret gives: where its devices meet, and how they write. */
export interface Channel {
  /** The relay's name for it, which says nothing of the secret. */
  room: string;
  seal(from: string, bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>>;
  /** Null when it isn't from `from`, or was changed on the way. */
  open(
    from: string,
    bytes: Uint8Array
  ): Promise<Uint8Array<ArrayBuffer> | null>;
}

const IV = 12;

export async function channelOf(secret: CryptoKey): Promise<Channel> {
  const room = new Uint8Array(
    await crypto.subtle.deriveBits(hkdf('room'), secret, 128)
  );
  const key = await crypto.subtle.deriveKey(
    hkdf('messages'),
    secret,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  const how = (iv: Uint8Array<ArrayBuffer>, from: string) => ({
    name: 'AES-GCM',
    iv,
    additionalData: utf8(from),
  });
  return {
    room: Array.from(room, (b) => b.toString(16).padStart(2, '0')).join(''),
    async seal(from, bytes) {
      const iv = crypto.getRandomValues(new Uint8Array(IV));
      const body = await crypto.subtle.encrypt(
        how(iv, from),
        key,
        new Uint8Array(bytes)
      );
      const out = new Uint8Array(IV + body.byteLength);
      out.set(iv);
      out.set(new Uint8Array(body), IV);
      return out;
    },
    async open(from, bytes) {
      try {
        return new Uint8Array(
          await crypto.subtle.decrypt(
            how(new Uint8Array(bytes.subarray(0, IV)), from),
            key,
            new Uint8Array(bytes.subarray(IV))
          )
        );
      } catch {
        return null;
      }
    },
  };
}

/** The secret in a QR code, and the key to talk about it. */
export const newCode = () =>
  toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

const CODE = /(?:^|#)pair=1\.([A-Za-z0-9_-]{43})$/;

export const codeLink = (app: string, code: string) =>
  `${app.replace(/#.*$/, '')}#pair=1.${code}`;

/** The code in a pairing link, or typed or pasted by itself. */
export function readCode(text: string): string | null {
  const t = text.trim();
  return CODE.exec(t)?.[1] ?? (/^[A-Za-z0-9_-]{43}$/.test(t) ? t : null);
}

export const codeChannel = async (code: string) =>
  channelOf(await baseKey(fromBase64Url(code)!));

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };

/** This device's half of a pairing. */
export interface Half {
  publicKey: string;
  /** The link's secret, once the other device's half is here. */
  finish(code: string, otherKey: string): Promise<CryptoKey | null>;
}

export async function newHalf(): Promise<Half> {
  const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
  const raw = await crypto.subtle.exportKey('raw', pair.publicKey);
  return {
    publicKey: toBase64Url(new Uint8Array(raw)),
    async finish(code, otherKey) {
      const mine = fromBase64Url(code);
      const theirs = fromBase64Url(otherKey);
      if (!mine || !theirs) return null;
      try {
        const shared = await crypto.subtle.deriveBits(
          {
            name: 'ECDH',
            public: await crypto.subtle.importKey(
              'raw',
              theirs,
              CURVE,
              false,
              []
            ),
          },
          pair.privateKey,
          256
        );
        const both = new Uint8Array(mine.length + shared.byteLength);
        both.set(mine);
        both.set(new Uint8Array(shared), mine.length);
        return await baseKey(both);
      } catch {
        return null;
      }
    },
  };
}
