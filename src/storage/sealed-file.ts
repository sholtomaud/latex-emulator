/**
 * A file encrypted with a passphrase (ADR 0065): the workspace backup of
 * someone whose work must not lie on a disk as it is.
 *
 * AES-256-GCM, with a key made from the passphrase by PBKDF2-HMAC-SHA-256:
 * the strongest that WebCrypto has. 600,000 rounds is OWASP's figure
 * (Password Storage Cheat Sheet). The layout, all of it before the text
 * authenticated:
 *
 *   0  "LATEXEMUSEA", 1  12 bytes: what this is, and the version
 *   12 rounds           uint32, big-endian
 *   16 salt             16 bytes
 *   32 nonce            12 bytes
 *   44 ciphertext, ending in GCM's 16-byte tag
 */
type Bytes = Uint8Array<ArrayBuffer>;

const MAGIC = new Uint8Array(
  [...'LATEXEMUSEA'].map((c) => c.charCodeAt(0)).concat(1)
);
const HEADER = 44;
const TAG = 16;
const ROUNDS = 600_000;
/** A file that asks for more is damaged, or made to hang the page. */
const MAX_ROUNDS = 10_000_000;
export const MIN_PASSPHRASE = 12;

export const isSealed = (file: Uint8Array): boolean =>
  MAGIC.every((b, i) => file[i] === b);

async function keyFrom(passphrase: string, salt: Bytes, iterations: number) {
  const { subtle } = crypto;
  const material = await subtle.importKey(
    'raw',
    // NFKC: the same passphrase from any keyboard is the same bytes.
    new TextEncoder().encode(passphrase.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function seal(
  bytes: Uint8Array,
  passphrase: string,
  { iterations = ROUNDS } = {}
): Promise<Bytes> {
  if (passphrase.length < MIN_PASSPHRASE)
    throw new Error(
      `Use a passphrase of at least ${MIN_PASSPHRASE} characters.`
    );
  const header = new Uint8Array(HEADER);
  header.set(MAGIC);
  new DataView(header.buffer).setUint32(12, iterations);
  crypto.getRandomValues(header.subarray(16));
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: header.slice(32), additionalData: header },
    await keyFrom(passphrase, header.slice(16, 32), iterations),
    bytes as Bytes
  );
  const out = new Uint8Array(HEADER + data.byteLength);
  out.set(header);
  out.set(new Uint8Array(data), HEADER);
  return out;
}

export async function unseal(
  file: Uint8Array,
  passphrase: string
): Promise<Bytes> {
  if (!isSealed(file)) throw new Error('This isn’t an encrypted backup.');
  const header = new Uint8Array(file.subarray(0, HEADER));
  const iterations =
    file.length >= HEADER + TAG ? new DataView(header.buffer).getUint32(12) : 0;
  if (!iterations || iterations > MAX_ROUNDS)
    throw new Error('That encrypted backup is damaged.');
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: header.slice(32), additionalData: header },
        await keyFrom(passphrase, header.slice(16, 32), iterations),
        new Uint8Array(file.subarray(HEADER))
      )
    );
  } catch {
    // GCM can't tell which.
    throw new Error('Wrong passphrase, or the backup is damaged.');
  }
}
