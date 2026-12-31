# 0085: Dictation with an on-device speech model

Status: accepted (December 2026). Issue: #242.

## Context

Authors want to speak a draft. Browsers' own speech recognition mostly sends the
sound to the browser's maker, and this app's text is unpublished.
[TinyASR](https://github.com/sholtomaud/tinyasr) (Apache 2.0) recognises speech
in the browser: 0.9 MB of WebAssembly and 35 MB of model and pause detector. It
punctuates, and takes a list of words to expect.

## Decision

- **An extension that ships with the app, off until asked for.** One from a file
  can't do it: the frame has no microphone, WebAssembly or network, and takes at
  most 5 MB (ADR 0069). Opening it would weaken it for every extension. So this
  is the app's own code, like the notation table. `Shipped.off` is new.
- **The model is on the app's own site**, in `dictation/`. No new host in the
  policy, and nobody else learns who dictates. `deploy.yml` fetches it from a
  fixed commit with `scripts/get-dictation.ts`, which checks each file's hash,
  and adds the licences. It isn't in the repository, whose history would keep
  every version of it.
- **Turning it on downloads it once**, with the share done beside the switch, in
  the toolbar and under the editor. Each file is checked against its SHA-256 and
  kept as it arrives, so trying again goes on with the rest. It is in a cache of
  its own: not in the precache, or everyone would download it, and not cleared
  by a release. An interrupted download isn't taken up again on the next visit
  until the author asks.
- **The engine runs in a worker.** The page's policy still allows no
  WebAssembly. A worker from the app's own address has the policy its response
  came with, and GitHub Pages sends none.
- **Only final text is written**, at the cursor, a sentence or so at a time,
  escaped as pasted prose is (ADR 0030). What may still change shows under the
  editor. With the cursor outside the body, it goes to the end of the text. It is
  the author's own typing to track changes, and isn't in the AI-use record: the
  words are theirs.
- **Words to expect** are the family names of cited authors, then the document's
  names and long words, at most 32. In a trial with a synthetic voice, "Emerdee
  synthesis, introduced by Odam" became "Emergy synthesis, introduced by Odum".
  It needs the engine's beam search, about a quarter slower than without.
- **One thread.** More need cross-origin isolation, which GitHub Pages can't turn
  on and which would affect everything the app embeds.

## Alternatives

- **The browser's `SpeechRecognition`.** No download, but see above, and Firefox
  has none.
- **Fetching the model from Hugging Face or GitHub** as the author turns it on.
  Simpler to deploy, but another host in the policy, and in who knows.

## Consequences

- WebAssembly we didn't write runs in the app, pinned by hash. The worker can
  reach the network, as the language worker can; only the sound, the model and
  the words to expect are given to it.
- A deploy needs the TinyASR repository to be there, and adds 36 MB to the site.
- A server that sends its own policy (an institution's copy) must allow
  `'wasm-unsafe-eval'` for the worker, run `scripts/get-dictation.ts`, and turn
  extensions on.
- On the four-core cloud machine it was tried on, it heard 1.3 to 2 times as fast
  as one speaks. A slower computer shows words later.
- English only. Spoken maths comes out as words.
- While it is on and has been used, the engine keeps about 120 MB of memory.
