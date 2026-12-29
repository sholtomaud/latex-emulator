# 0066: Locking remembered keys with a passkey or the system's keychain

Status: accepted (December 2026). #105. Builds on ADRs 0024 and 0055.

## Context

A remembered key goes to the browser's password manager, or encrypted into
IndexedDB with a key that lies beside it (ADR 0024). The second stops nobody
who has a copy of the browser's files and can run them in a browser. The
maintainer asked for the operating system's keychain, and institutions will
ask the same. A web page can't reach it.

## Decision

- **The user chooses** in Assistant setup. The default doesn't change. Every
  remembered secret moves together, and the old copy is removed only once the
  new one is written.
- **Both ways encrypt the same blob** (`src/storage/wrapped-vault.ts`): it
  stays in IndexedDB, AES-256-GCM, and the key is made by HKDF-SHA-256 from 32
  secret bytes that are never stored with it. They differ in who gives the
  bytes.
- **A passkey** gives them through WebAuthn's PRF extension
  (`src/storage/passkey.ts`), after a fingerprint, face or PIN, once a session.
  - Reported support (December 2026, Corbado's tests; we tried only
    Chromium's virtual authenticator): Android, macOS 15 and iOS 18 with their
    own passkeys, and Windows 11 since the February 2026 update. Several
    password managers' passkeys give nothing. So the app offers it unless the
    browser says it can't, and if the device then can't, nothing changes.
- **The keychain** gives them through the bridge (`src/bridge/keychain.ts`),
  which now holds one random key for each site there. It uses the program each
  system has: `security` on macOS, `secret-tool` on Linux, the Credential
  Manager from Windows PowerShell. The key goes in on standard input, never on
  a command line.
  - The keychain holds a key and not the secrets themselves because these
    stores limit the size of an entry (2,560 bytes on Windows), and
    because a change to the secrets then needs no write there.
  - A desktop wrapper (Tauri) was the alternative. It would be a second
    application to build, sign and update; the bridge already runs.
  - The bridge's own token can't be behind the keychain it leads to, so it
    stays encrypted beside it, as in ADR 0024.
- **A secret is never saved over ones that couldn't be read.** Before, a
  dismissed password prompt followed by Remember could do that.
- If the passkey or the keychain's key is lost, **Forget the locked keys**
  starts again. The API keys themselves can be made anew at each provider.

## Consequences

- A copied browser profile no longer opens the keys by itself.
- Neither protects against code running on the app's own origin while the keys
  are open. Nor does the keychain stop another program the same user runs:
  it can ask the keychain, or use the bridge's token.
- With the keychain, keys open only while the bridge runs.
- Tested for real: libsecret with GNOME Keyring, by hand. The macOS and
  Windows commands are tested only for what is run, not on those systems.
