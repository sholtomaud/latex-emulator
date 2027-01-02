# Cryptography

What LaTeX Emulator encrypts, hashes and signs, with what, and how each
stands against a quantum computer. It is written for a security team, from an
audit of the code in December 2026, kept up to date since. A test (`src/policy/cryptography.test.ts`)
fails when code that uses cryptography isn't listed in the last section.

## In short

- The app has **no accounts**, and no server but a relay that helps two paired
  devices find each other. Documents stay in the user's browser and on the
  devices they pair. What can leave it, and when, is in [outbound/](outbound/README.md).
- What the app encrypts itself uses **AES-256-GCM**, through the browser's
  WebCrypto or Node's crypto. There is no cryptographic code of our own and no
  cryptographic library.
- **The app uses no public-key cryptography to protect stored data**, so there
  is nothing in a stolen copy for a quantum computer to break that way.
- **The app signs nothing.** Timestamps are signed by an outside authority,
  with classical algorithms.
- **In transit** it depends on the browser and on each server. Post-quantum
  protection there isn't ours to promise: see below.

## Not encrypted

Said first, because it matters most.

- **Documents, versions, comments and chats** are stored by the browser as
  they are. Use the disk encryption of the operating system, or a RAM-only tab
  ([ADR 0065](decisions/0065-private-copies-and-ram-only.md)), which writes
  nothing.
- **Backups and project folders**, unless the backup is made with a
  passphrase.
- **A link that shares a document for feedback** holds the whole document.
  Whoever has the link can read it. Browsers don't send that part of a link to
  the server.
- **The Zotero plugin's connections** are kept as text in Zotero's
  preferences. They open only the plugin, on the same computer.
- **Requests to this computer** (`127.0.0.1`: Zotero, the bridge, a local
  model) use http. They don't leave the computer.

## At rest

| What                                                     | How                                                                                                                                                                                                   | Against a quantum computer                                                                          |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Remembered API keys and tokens, by default               | The browser's password manager where it has one. Its encryption is the browser's                                                                                                                      | Ask the browser's maker                                                                             |
| The same, with no password manager                       | AES-256-GCM. A new random key and nonce for each save. The browser won't export the key, but keeps it beside the data, so a full copy of the browser's files can be opened by running it in a browser | AES-256 is considered safe                                                                          |
| The same, locked with a passkey or the system's keychain | AES-256-GCM. The key is made with HKDF-SHA-256 from 32 bytes that the passkey (WebAuthn's PRF, an HMAC) or the keychain gives                                                                         | Safe: all of it symmetric. The passkey's own signature isn't used                                   |
| An encrypted backup                                      | AES-256-GCM. The key is made from the passphrase with PBKDF2-HMAC-SHA-256, 600,000 rounds and a random salt. The passphrase has at least 12 characters                                                | The cipher is safe. The passphrase is the weak part, today as well as later: use a long, random one |
| Tokens the bridge has given out                          | Only their SHA-256, in a file that only the user can read. Each token is 32 random bytes                                                                                                              | Safe                                                                                                |

“Considered safe” means that the best known attack, Grover's algorithm, still
leaves AES-256 about 128 bits of strength.

## In transit

Browsers now agree keys with a hybrid of X25519 and ML-KEM-768 (FIPS 203)
whenever the server can: Chrome and Edge since version 131, Firefox since 132,
Safari on iOS 26 and macOS 26. Traffic recorded today can then not be read by a
later quantum computer. With a server that can't, the browser uses ordinary
TLS and doesn't say so.

So it depends on where the app is hosted and on each service it contacts, and
we have not measured them. To check one, with OpenSSL 3.5 or later:

```bash
openssl s_client -connect latex.example.org:443 -groups X25519MLKEM768 </dev/null
```

It connects only if the server supports the hybrid. An institution that needs
post-quantum protection for everything can host
[its own copy](private-build.md) on a server that does, and allow only
services that do.

The certificates that say who a server is are still signed classically
everywhere. That matters only once a quantum computer exists: it can't be used
on recorded traffic.

**Between two paired devices**
([ADR 0103](decisions/0103-paired-devices.md)) everything is sealed with
AES-256-GCM, inside the browser's own WebRTC encryption. The key is made with
HKDF-SHA-256 from two things: 32 random bytes shown in the QR code, which never
go over the network, and an ECDH exchange (P-256). Breaking ECDH with a quantum
computer is not enough: the QR code's bytes are needed as well. Someone who
photographs the code before it is used can pair in the other device's place.

## Integrity and time

- **SHA-256** names each saved version, image and backup entry. It finds
  changes; it doesn't prove who made them. It is considered safe.
- **Timestamps** (RFC 3161, from Sigstore,
  [ADR 0060](decisions/0060-timestamps-and-zenodo.md)) are signed by the
  authority with a classical algorithm. The app checks that the answer is for
  its own hash and request, and **not the signature**: the evidence download
  has the certificates and the OpenSSL command for that. A timestamp can be
  renewed: have the version stamped again, by an authority with a post-quantum
  signature, before the old one can be forged.
- **SHA-1** is used once, to find an uploaded file in the Internet Archive,
  which lists files by it. Nothing relies on it for security.
- **The app's own code** comes over https. Packages are pinned by SHA-512 in
  `package-lock.json`, and GitHub Actions by commit. Releases aren't signed.

## What is planned

- **Post-quantum signatures** (ML-DSA, FIPS 204) come with the first thing we
  sign: licences (#70) or a shared history (#91). Those should use Ed25519
  and ML-DSA together, so that breaking one isn't enough. In December 2026
  WebCrypto had ML-DSA in only one browser engine, and a library would be a new
  dependency, so nothing is chosen yet.

## What this doesn't protect against

Code running in the app's own page, a malicious browser extension, or malware
running as the user can read what the user can. Encryption at rest helps
against a lost disk or a copied profile, not against those.

## Where it is in the code

| File                                      | What for                                                    |
| ----------------------------------------- | ----------------------------------------------------------- |
| `src/storage/secret-store.ts`             | Remembered secrets, encrypted                               |
| `src/storage/wrapped-vault.ts`            | The same, locked by a passkey or the keychain               |
| `src/storage/passkey.ts`                  | The passkey's secret; random challenges                     |
| `src/storage/app-vault.ts`                | Chooses between them                                        |
| `src/storage/sealed-file.ts`              | Encrypted backups                                           |
| `src/bridge/keychain.ts`                  | The random key in the system's keychain                     |
| `src/bridge/server.ts`                    | The bridge's tokens and pairing code                        |
| `src/references/zotero-plugin-service.ts` | The code shown when pairing with Zotero                     |
| `zotero-plugin/src/zotero/main.ts`        | The plugin's tokens                                         |
| `src/provenance/deposit-service.ts`       | A timestamp request's random number                         |
| `src/provenance/depositor.ts`             | SHA-1, for the Internet Archive                             |
| `src/workspace/versions.ts`               | SHA-256 of a version                                        |
| `src/workspace/image-library.ts`          | SHA-256 of an image                                         |
| `src/workspace/backup.ts`                 | Checks a backup's contents                                  |
| `src/workspace/folder-save.ts`            | Finds changes made in a folder                              |
| `src/assistant/review/paragraphs.ts`      | Remembers which paragraphs were reviewed                    |
| `src/pwa/precache.ts`                     | The offline copy's version                                  |
| `src/dictation/model.ts`                  | Checks that the speech model arrived whole                  |
| `src/embed/frame.ts`                      | `Math.random`, to tell one frame from another: not a secret |
| `src/sync/keys.ts`                        | Paired devices: their secrets, and what they send           |
| `src/sync/link.ts`                        | A device's name in the relay's room                         |
| `src/sync/local-documents.ts`             | Checks an image from a paired device                        |
