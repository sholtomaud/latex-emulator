# 0065: Private copies with a policy, and RAM-only tabs

Status: accepted (December 2026). #68.

## Context

Some organisations can't let unpublished work reach outside services. The app
has no server, so such an organisation can host its own copy as static files.
It needs to decide what that copy may connect to, and its users need to see
what was decided. The maintainer also asked for a mode that writes nothing to
disk.

## Decision

### 1. The policy is in the page

- An administrator writes `policy.json` and runs
  `scripts/build-private.ts`, which builds the app and writes the policy into
  `index.html`. [docs/private-build.md](../private-build.md) is their guide.
- It is not a file the app fetches. A fetched policy can fail to load, and
  the app would have to choose between not starting and starting without it.
  In the page it is always there, works offline, and is replaced together with
  the CSP that enforces it. The cost is that a change means running the script
  again.
- **What a policy leaves out is off.** The script refuses a file with a name
  it doesn't know, so a typing mistake doesn't quietly switch something off.
  A page whose policy can't be read allows nothing.

### 2. Two locks on the network

- **The CSP** in `index.html` names only the hosts the policy allows. The
  browser enforces it, whatever the app's code does. `form-action` and
  `base-uri` are closed too.
- **`fetch` is wrapped** before any other code runs (`src/policy/boot.ts`), so
  that a refused request says why, and the status bar names the host.
- Services have names (`doi`, `papers`, `zenodo`…), each with its hosts, in
  one table in `src/policy/policy.ts`. A test fails when a host is added to
  the published app's CSP without a service.
- The embeddable components' host pages have no policy, so a private copy
  leaves them out.

### 3. The status bar says what is true

Its text is worked out from the policy. “Nothing leaves this device” shows
only when no other computer can be reached; otherwise it names the sites, or
how many. It is about what the app sends: links the user opens, files they
download and links they share are theirs. With agents allowed it says so,
because an agent on the computer can pass on what it reads.

The bar shows only with a policy or in a RAM-only tab. It is added beside the
app, not in the app's own layout.

### 4. RAM-only

- `?ram-only` in the address, the link in the Storage view, or
  `"storage": "memory"` in a policy. An address survives a reload and can be
  bookmarked, and the choice itself needn't be stored.
- `boot.ts` takes `indexedDB` away and puts stand-ins in memory for
  `localStorage` and `sessionStorage` (browsers write the second to disk to
  restore tabs). Every store already keeps to memory when IndexedDB can't be
  opened, so stores added later are covered without knowing about the mode.
- Secrets can't be remembered, by the browser's password manager either.
- Closing the tab asks first while there is work newer than the last backup.
- **Not promised:** the operating system may swap memory to disk, the browser
  keeps its own history and crash data, and the app's program files are still
  cached. Files the user saves are saved.

### 5. An encrypted backup

- For everyone, in the Storage view: the usual backup zip, sealed with a
  passphrase (`src/storage/sealed-file.ts`).
- AES-256-GCM with a key from PBKDF2-HMAC-SHA-256, 600,000 rounds, OWASP's
  figure. Argon2id would resist guessing better, but WebCrypto lacks it and it
  would be a dependency. Hence the 12-character minimum.
- The rounds are in the file, so they can be raised later.

## Consequences

- An organisation can check the promise by reading one line of the page.
- The policy governs an honest copy. Someone who can change the files on the
  server can change the policy.
- A plain-http model server can't be reached from a copy served over https
  (mixed content), except on the user's own computer.
- Licence details are shown, not enforced: licences are #70.
- Keeping RAM-only work alive on other machines needs sync (#91).
