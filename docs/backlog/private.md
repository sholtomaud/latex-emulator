# Private copies and secrets

Open work on an organisation's own copy of the app, RAM-only tabs, where
secrets are kept, and the cryptography. Lane G, ADRs 0065 to 0067. How these
files work: [backlog.md](../backlog.md).

## In progress

- **Private copies** (#68, ADR 0065) are done: the policy file, RAM-only tabs
  and the encrypted backup.

## Deferred follow-ups

- Replicating a RAM-only workspace to other devices or an always-on node:
  part of sync (#91).
- Buttons for a service the policy leaves out are still shown (except Zotero,
  agents and the assistant's providers); using one says that it isn't allowed.
- The paper index's embedding server must be on the user's computer: a policy
  can't offer one on the network yet.
- Enforcing a licence: #70.

## For AGENTS.md

- §5, after `storage/`: "`policy/`: an organisation's policy for its own copy,
  the request guard and RAM-only mode (ADR 0065); `boot.ts` runs before
  everything else". Under `components/`: "`privacy-bar/`: what a private copy
  may connect to". Under `scripts/`: "`scripts/build-private.ts`: an
  organisation's copy from its `policy.json` (docs/private-build.md)".
- §9: "A host added to the CSP belongs to a service in `src/policy/policy.ts`,
  so that a policy can switch it off." And: "RAM-only mode takes IndexedDB
  away: every store must keep to memory when it can't be opened."
- docs/backlog.md's table: "Private copies and secrets | private.md | G |
  0065–0067".
