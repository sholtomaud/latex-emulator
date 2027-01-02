# Storing documents

Open work on browser storage, project folders, versions and cloud drives. How these files work: [backlog.md](../backlog.md).

## In progress

- **The same documents on a phone and a laptop** (#293).
  - Done (ADR 0103): the history (#296), merging (#297) and pairing by QR code
    (#301). It is hidden until the relay runs somewhere: deploy `relay/`, set
    `RELAY` in `src/sync/relay-address.ts`, and add its host to `connect-src`.
  - Then: the editor on a phone (#298), the drives on the same history (#299,
    #300), backups that run by themselves (#294), and the app's own domain
    (#295), which is a separate job.
  - Later: passing sealed text through the relay where networks block direct
    connections; chats and settings between devices.

## For AGENTS.md

- §1, for "No backend. Everything runs client-side": "No backend, but for a
  relay that lets two paired devices find each other and sees no text (ADR
  0103)."
- §5: `src/sync/` (paired devices: history, merging, keys, QR code; pure but
  for `link.ts`, `meeting.ts`, `local-documents.ts` and `sync-service.ts`),
  `src/components/device-panel/`, and `relay/` (the relay, on Cloudflare).
- §9: paired devices exchange documents directly, sealed (ADR 0103).

## Next

- ~~**Versions on disk** (ADR 0015 B2)~~ (done, December 2026): with a
  folder linked, each saved version is written once to
  `versions/<name>-v1.2.0.tex` and listed in `versions/versions.json`;
  opening a folder brings them back, checked against their SHA-256.
- **OneDrive and Google Drive** (ADR 0015 phases C and D, below).
  Sign-in, then backup and sync of project folders. The owner must first
  create the Microsoft Entra ID and Google Cloud app registrations.
- **Project folders and cloud drives (ADR 0015).** Each phase is its own
  PR. Phases A (zip download, `npm run check:projects`) and B (save to a
  folder, open a folder, save as you type) are done.
  - C. OneDrive: PKCE sign-in in a popup, `Files.ReadWrite.AppFolder`,
    explicit save and open, the version check before overwriting. Needs a
    Microsoft Entra ID app registration.
  - D. Google Drive on the same `CloudDrive` interface, scope `drive.file`.
    Needs a Google Cloud OAuth client.
  - Later: export a document other than the open one (from the explorer);
    automatic saving to the drive (off by default), versions in the
    drive.

## Deferred follow-ups

- Folders (ADR 0015 B): "Back up all" into a chosen folder on a schedule; detect a folder's
  `.tex` changed elsewhere and offer to load it (today a save just
  reports the conflict).
- Storage (ADR 0019): a reminder to back up when the app closes with
  unbacked-up edits; `QuotaExceededError` named in the save-failed notice;
  backup of the Zotero and other preferences.
- Documents (ADR 0005): say in the UI that documents live only in this
  browser until export/sync exists (ADR 0015).
- Versions (ADR 0006): pruning or export of versions.
