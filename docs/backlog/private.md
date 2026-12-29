# Private copies and secrets

Open work on an organisation's own copy of the app, RAM-only tabs, where
secrets are kept, and the cryptography. Lane G, ADRs 0065 to 0067. How these
files work: [backlog.md](../backlog.md).

## In progress

- **Private copies** (#68, ADR 0065) are done: the policy file, RAM-only tabs
  and the encrypted backup.
- **Locked keys** (#105, ADR 0066) are done: with a passkey, or by the
  system's keychain through the bridge.
- **Azure OpenAI with a key** (part of #67, ADR 0067) is done.
- **The cryptography audit** (part of #104) is done:
  [cryptography.md](../cryptography.md). Post-quantum signatures wait for the
  first thing the app signs (#70, #91).

## Next

- Try Azure OpenAI with a real resource: does it answer requests from a web
  page (CORS)?
- Signing in with Microsoft (#67): waits for the maintainer to register the
  app with Entra ID. The provider then sends the token in place of the key.
- Try the keychain on macOS and Windows, and passkeys on real devices: CI has
  neither. The commands are in `src/bridge/keychain.ts`.

## Deferred follow-ups

- Replicating a RAM-only workspace to other devices or an always-on node:
  part of sync (#91).
- Buttons for a service the policy leaves out are still shown (except Zotero,
  agents and the assistant's providers); using one says that it isn't allowed.
- The paper index's embedding server must be on the user's computer: a policy
  can't offer one on the network yet.
- Enforcing a licence: #70.

- Extensions (#71): a policy can't allow or forbid them yet. When both are
  merged, `extensionsAllowed()` in `src/extensions/extensions-service.ts`
  should ask the policy (off unless it says `extensions: true`).

## For AGENTS.md

- §5, after `storage/`: "`policy/`: an organisation's policy for its own copy,
  the request guard and RAM-only mode (ADR 0065); `boot.ts` runs before
  everything else". Under `components/`: "`privacy-bar/`: what a private copy
  may connect to". Under `scripts/`: "`scripts/build-private.ts`: an
  organisation's copy from its `policy.json` (docs/private-build.md)".
- §9: "A host added to the CSP belongs to a service in `src/policy/policy.ts`,
  so that a policy can switch it off." And: "RAM-only mode takes IndexedDB
  away: every store must keep to memory when it can't be opened."
- §9, Secrets: add "or, if the user chooses, encrypted with a key held by a
  passkey or the system's keychain (ADR 0066)".
- §9: "Code that uses cryptography is listed in `docs/cryptography.md`; a
  test checks it. In the CSP, never `ws:` without a host: it means any host."
- §14, step 14, the providers: add Azure OpenAI with a key (ADR 0067).
- docs/backlog.md's table: "Private copies and secrets | private.md | G |
  0065–0067".
