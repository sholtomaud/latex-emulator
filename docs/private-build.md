# Hosting your own copy

An organisation can run LaTeX Emulator from its own web server. It is a
folder of static files: there is no server program, database or account. A
policy decides what the copy may connect to. Whatever the policy leaves out
is off. ([ADR 0065](decisions/0065-private-copies-and-ram-only.md) says why it
works this way.)

## Build it

You need Node 25 and this repository.

```bash
npm ci
cp docs/policy-example.json policy.json   # then edit it
node scripts/build-private.ts policy.json private/
```

Copy everything in `private/` to your server. Run the script again after
changing the policy or updating the app. A policy with a mistake isn't built:
the script lists what is wrong.

Serve it over **https** (browsers need that for offline use, encryption and
the password manager), and answer unknown addresses with `index.html` if your
server doesn't use `404.html`.

## The policy

| Setting | What it does |
| --- | --- |
| `organisation` | Your name. The only setting you must give. |
| `contact` | Whom users should ask, shown in the status bar. |
| `site` | The address it is served from, ending in `/`. Needed if that isn't the root of a site, or if you allow `zotero-app` or `agents`: the plugin and the bridge answer only this site. |
| `storage` | `browser` (the default) keeps documents in the user's browser. `memory` writes nothing to disk: closing the tab loses what wasn't backed up. |
| `services` | What may be looked up or connected to: see below. |
| `assistant.providers` | `anthropic`, `openrouter`, `gemini`, `azure`, `local`. None: the assistant is off. |
| `assistant.localServers` | Addresses of your own model servers, for `local`. They must speak the OpenAI-compatible API and allow this site (CORS). None: any port on the user's own computer. |
| `assistant.azureResources` | Your Azure OpenAI endpoints, for `azure`, over `https`. The first is filled in for users; each still needs a key. It can be a gateway of your own that takes the key in an `api-key` header. None: any resource on Azure. |
| `extensions` | `true` lets [extensions](extensions.md) run: the app's own, and any a user adds from a file. They have no network. Otherwise they are off. |
| `library.resolver`, `library.proxy` | Your OpenURL link resolver and EZproxy address, used where a user hasn't set their own. |
| `styles`, `defaultStyle` | Style profiles, as the app exports them, and the one documents start with. |
| `licence` | `holder`, `reference` and `expires`, shown in the status bar. |

| Service | What it is for |
| --- | --- |
| `doi` | Adding references by DOI, and checking for retractions |
| `papers` | Finding papers, related work and originality |
| `free-copies` | Free copies of papers |
| `zotero-web` | A library on zotero.org |
| `zotero-app` | Zotero on the user's own computer |
| `timestamps` | Trusted timestamps for versions |
| `zenodo` | Deposits on Zenodo |
| `internet-archive` | Copies of cited web pages |
| `agents` | Agents on the user's computer, such as Claude Code |

[outbound/](outbound/README.md) says exactly what each one sends. The checks
in “Check it all” use `doi` and `papers`.

## Check it

Open the page's source. The `connect-src` part of its
`Content-Security-Policy` is the whole list of what the browser lets the app
contact. You can send the same policy as an HTTP header too.

The bar at the bottom of the window says the same in words. It says
“Nothing leaves this device” only when no other computer is allowed.

[cryptography.md](cryptography.md) says what is encrypted and how, for your
security team, with a command to check that your server offers post-quantum
TLS.

## What it doesn't do

- It doesn't stop a user from downloading a file, sharing a link that holds
  the document, or opening an outside link.
- Memory-only storage can't stop the operating system from swapping memory to
  disk.
- A model server at an `http://` address can't be reached from an `https://`
  site, except on the user's own computer. Give it a certificate.
