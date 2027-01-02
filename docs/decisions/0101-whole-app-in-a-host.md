# 0101: The whole app inside another app, which keeps the document

Status: accepted (January 2027). #288, #289. Builds on ADRs 0019, 0032 and 0056.
ADR 0102 changes what the browser keeps.

## Context

GSSK Studio's Write pane embeds `<latex-source-editor>` and `<latex-document>`
(ADR 0032). Everything else in the app (comments, versions, the assistant,
citations, track changes) is missing there, and each new feature would have to
be rebuilt for embedding. Its maintainer asked for all of it. The app, though,
keeps its own documents in IndexedDB, and two apps that each keep a copy of one
paper will disagree.

## Decision

### 1. One document, kept by the host

- `?hosted=<name>` starts the app in hosted mode. The host opens a paper over
  the iframe protocol (ADR 0056), and hears of every change. The app keeps no
  copy: IndexedDB is off, session storage is in memory, and no secret can be
  remembered. Only preferences (pane sizes, zoom) stay, in `localStorage`
  under the host's name, so they never mix with the app's own on that origin.
- `LatexPaper` holds the text, the `.bib` files, `workspace` and `images`.
  `workspace` is the backup's manifest (ADR 0019), which is already versioned
  and checked when read. The text and the `.bib` files are left out of it, so
  there is one copy of each. The author's CV is left out too, because a host
  may pass the paper on.
- The text is sent at once, the rest shortly after the last change. `flush()`
  gives the paper with nothing waiting.
- A `workspace` that can't be read (damaged, or from a newer version) doesn't
  stop the text from opening. The app says so, and gives the host back what it
  had, so nothing is lost.

### 2. The same app

There is no second set of components and no list of features to keep in step.
Hidden are only the things that are the host's: where documents are stored,
deleting the paper, and the brand logo. Without a router, a reviewer's reply
link is pasted in Comments. Pages and downloads of the published site (the
Zotero plugin, the bridge, feeds, the review page) are linked there.

### 3. The host's figures

The figures of ADR 0033 work here: they are offered, drawn, opened by a
double-click, and put in the project folder, the arXiv package and the Word
file. They aren't saved with the paper, because the host makes them afresh.

### 4. Its own build, on the host's origin

- `npm run build:hosted` makes `dist-hosted/`: the app with relative paths and
  the client, to serve with the host. It has no service worker, and the same
  source gives the same bytes, so a host can verify a copy.
- Only a page of the same origin can drive it. The app would otherwise hand a
  document, and a model key typed in the session, to a page elsewhere.
- It is an iframe, not elements in the host's page, because the app has its
  own stores, shortcuts and styles, of which there can be one on a page.

The interface is 1.3.0: it only adds.

## Consequences

- A feature added to the app reaches hosts with the next copy of the build.
- The iframe is a page with the app's own Content-Security-Policy. A host with
  a stricter one doesn't pass it on: what the app can send is what
  `docs/outbound/` lists, each on the author's action.
- A store added for a document must be in the backup, as now, and its `change`
  event heard in `src/hosted/hosted-service.ts`, or the host learns of it late.
- The chats, style profiles and extensions, which belong to the person and not
  to a paper, last only as long as the page (#290; since kept, ADR 0102).
- The build is about 11 MB, most of it Monaco, fonts and dictionaries.
