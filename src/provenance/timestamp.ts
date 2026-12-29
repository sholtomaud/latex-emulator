/**
 * Trusted timestamps (ADR 0060): RFC 3161. The authority is sent the
 * SHA-256 of a version's .tex and signs it together with the time. What is
 * checked here is that the reply answers this request (RFC 3161 §2.4.2);
 * its signature is checked with openssl, from the evidence download, by
 * whoever needs convincing. Pure; the fetch is passed in.
 */
import { fromBase64, fromHex, toBase64, toHex } from './bytes.ts';
import { der, readDer } from './der.ts';
import type { DerNode } from './der.ts';

/**
 * Sigstore's public authority. The browser can reach it because it answers
 * any web page (sigstore/timestamp-authority issue 1549); most authorities
 * don't.
 */
export const AUTHORITY = {
  name: 'Sigstore',
  url: 'https://timestamp.sigstore.dev/api/v1/timestamp',
  chain: 'https://timestamp.sigstore.dev/api/v1/timestamp/certchain',
} as const;

export interface TimestampProof {
  /** Who signed: a host name. */
  authority: string;
  /** The time signed, in ms since the epoch. */
  at: number;
  /** The authority's whole reply (a .tsr file), in base64. */
  reply: string;
  /** Its certificates (PEM), for checking the signature later. */
  chain?: string;
}

const SEQUENCE = 0x30;
const INTEGER = 0x02;
const OCTETS = 0x04;
const OID = 0x06;
const TIME = 0x18;

/** 2.16.840.1.101.3.4.2.1 */
const SHA256 = fromHex('608648016503040201');
/** id-signedData, 1.2.840.113549.1.7.2 */
const SIGNED_DATA = '2a864886f70d010702';
/** id-ct-TSTInfo, 1.2.840.113549.1.9.16.1.4 */
const TST_INFO = '2a864886f70d0109100104';

/** A TimeStampReq (RFC 3161 §2.4.1), asking for the certificate too. */
export function timestampRequest(
  sha256: string,
  nonce: Uint8Array
): Uint8Array {
  return der(
    SEQUENCE,
    der(INTEGER, Uint8Array.of(1)),
    der(
      SEQUENCE,
      der(SEQUENCE, der(OID, SHA256), Uint8Array.of(0x05, 0x00)),
      der(OCTETS, fromHex(sha256))
    ),
    der(INTEGER, nonce),
    der(0x01, Uint8Array.of(0xff))
  );
}

/** Eight random bytes as a positive DER integer of full length. */
export function newNonce(random: Uint8Array): Uint8Array {
  const nonce = random.slice(0, 8);
  nonce[0] = (nonce[0] & 0x7f) | 0x40;
  return nonce;
}

export interface TimestampReply {
  sha256: string;
  at: number;
  /** In hex, '' when the authority left it out. */
  nonce: string;
}

/** What a TimeStampResp says. Throws when it was refused or is malformed. */
export function readTimestampReply(bytes: Uint8Array): TimestampReply {
  const [status, token] = inside(only(readDer(bytes), SEQUENCE));
  const info = inside(status);
  // PKIStatus: 0 granted, 1 granted with modifications.
  if (info[0]?.tag !== INTEGER || info[0].body.length !== 1)
    throw new Error('The authority’s answer is not a timestamp.');
  if (info[0].body[0] > 1) {
    const text = info
      .filter((n) => n.tag === SEQUENCE)
      .flatMap((n) => readDer(n.body))
      .map((n) => new TextDecoder().decode(n.body))
      .join(' ');
    throw new Error(
      `The authority refused to make a timestamp${text ? `: ${text}` : '.'}`
    );
  }
  const [type, content] = inside(token);
  if (toHex(type.body) !== SIGNED_DATA) throw notOne();
  const signed = inside(only(readDer(content?.body ?? empty), SEQUENCE));
  const encapsulated = inside(signed[2]);
  if (toHex(encapsulated[0]?.body ?? empty) !== TST_INFO) throw notOne();
  const octets = only(readDer(encapsulated[1]?.body ?? empty), OCTETS);
  const tst = inside(only(readDer(octets.body), SEQUENCE));
  const [algorithm, hash] = inside(tst[2]);
  if (toHex(inside(algorithm)[0].body) !== toHex(SHA256)) throw notOne();
  const time = tst.find((n) => n.tag === TIME);
  if (!time) throw notOne();
  const after = tst.slice(tst.indexOf(time) + 1);
  return {
    sha256: toHex(hash.body),
    at: readTime(new TextDecoder().decode(time.body)),
    nonce: toHex(after.find((n) => n.tag === INTEGER)?.body ?? empty),
  };
}

const empty = new Uint8Array();
const notOne = () => new Error('The authority’s answer is not a timestamp.');

function only(nodes: DerNode[], tag: number): DerNode {
  if (nodes.length !== 1 || nodes[0].tag !== tag) throw notOne();
  return nodes[0];
}

function inside(node: DerNode | undefined): DerNode[] {
  if (node?.tag !== SEQUENCE) throw notOne();
  const nodes = readDer(node.body);
  if (!nodes.length) throw notOne();
  return nodes;
}

/** GeneralizedTime as RFC 3161 writes it: YYYYMMDDhhmmss[.s…]Z. */
function readTime(text: string): number {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\.\d+)?Z$/.exec(text);
  const at = m
    ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`)
    : NaN;
  if (Number.isNaN(at)) throw notOne();
  return at + Math.floor(Number(m![7] ?? 0) * 1000);
}

export interface TimestampDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  random: () => Uint8Array;
  signal?: AbortSignal;
}

/** Have the authority sign this hash now. Only the hash and a nonce go out. */
export async function requestTimestamp(
  sha256: string,
  { fetch, random, signal }: TimestampDeps
): Promise<TimestampProof> {
  const nonce = newNonce(random());
  const common: RequestInit = {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
  };
  let bytes: Uint8Array;
  try {
    const res = await fetch(AUTHORITY.url, {
      ...common,
      method: 'POST',
      headers: { 'content-type': 'application/timestamp-query' },
      body: timestampRequest(sha256, nonce) as Uint8Array<ArrayBuffer>,
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (cause) {
    throw new Error(
      `No answer from the timestamp authority (${new URL(AUTHORITY.url).host}). Try again later: a later timestamp still proves the text existed by then.`,
      { cause }
    );
  }
  let reply: TimestampReply;
  try {
    reply = readTimestampReply(bytes);
  } catch (e) {
    // A DER error says nothing to an author.
    throw e instanceof Error && !e.message.startsWith('DER') ? e : notOne();
  }
  if (reply.sha256 !== sha256 || reply.nonce !== toHex(nonce))
    throw new Error('The timestamp is for something else, so it was not kept.');
  // Useful later, but the timestamp stands without it.
  const chain = await fetch(AUTHORITY.chain, common)
    .then((r) => (r.ok ? r.text() : ''))
    .catch(() => '');
  return {
    authority: new URL(AUTHORITY.url).host,
    at: reply.at,
    reply: toBase64(bytes),
    ...(chain.includes('-----BEGIN CERTIFICATE-----') ? { chain } : {}),
  };
}

/** Whether a stored proof really is for this hash and time. */
export function proves(proof: TimestampProof, sha256: string): boolean {
  try {
    const reply = readTimestampReply(fromBase64(proof.reply));
    return reply.sha256 === sha256 && reply.at === proof.at;
  } catch {
    return false;
  }
}

/** "28 December 2026, 12:57:19 UTC": the same words for every reader. */
export function utc(at: number): string {
  const d = new Date(at);
  const day = d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return `${day}, ${d.toISOString().slice(11, 19)} UTC`;
}

export interface EvidenceFile {
  path: string;
  bytes: Uint8Array;
}

/** What someone else needs to check a timestamp without this app. */
export function evidence(
  fileName: string,
  source: string,
  sha256: string,
  proof: TimestampProof
): EvidenceFile[] {
  const encode = (s: string) => new TextEncoder().encode(s);
  const check = proof.chain
    ? `openssl ts -verify -data ${fileName} -in ${fileName}.tsr -CAfile certificates.pem`
    : `openssl ts -verify -data ${fileName} -in ${fileName}.tsr -CAfile <certificates of ${proof.authority}>`;
  return [
    { path: fileName, bytes: encode(source) },
    { path: `${fileName}.tsr`, bytes: fromBase64(proof.reply) },
    ...(proof.chain
      ? [{ path: 'certificates.pem', bytes: encode(proof.chain) }]
      : []),
    {
      path: 'README.txt',
      bytes:
        encode(`${proof.authority} signed that the file ${fileName}, with SHA-256
${sha256},
existed at ${utc(proof.at)} (an RFC 3161 timestamp).

To check that, with OpenSSL:

  ${check}
  openssl ts -reply -in ${fileName}.tsr -text

The first says "Verification: OK" if the signature is good and the file is
unchanged; the second prints the time. To be sure that the certificates are
the authority's own, get them from it: ${AUTHORITY.chain}
`),
    },
  ];
}
