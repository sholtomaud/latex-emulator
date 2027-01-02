# Paired devices

Only on a site with a relay (`src/sync/relay-address.ts`).

- **To:** the relay, `latex-emulator-relay.sholto-maud.workers.dev`
  (`relay/worker.ts`), the STUN server
  `stun.cloudflare.com:3478`, and the other device, directly.
- **When:** the user clicks "Pair a device…", or opens or pastes a pairing
  link. After that, whenever the app is open and a device is paired, until it
  is removed.
- **Sends:**
  - To the relay: a room's name and a name for this device in it, both made
    from secrets and saying nothing of them, and a few sealed messages that
    arrange the connection. Never any document text. It sees the IP address.
  - To the STUN server: a request for this device's address on the internet.
  - To the other device: the documents with their images, comments, tracked
    changes, saved versions and `.bib` files, sealed with a key only the two
    devices have.
- **Why it is allowed:** ADR 0103.
