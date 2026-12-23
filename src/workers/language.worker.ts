import { createResponder } from './language-protocol.ts';
import { HunspellDictionary } from '../latex/spell/hunspell.ts';
import { EXTRA_WORDS } from '../latex/spell/extra-words.ts';
// Fingerprinted by Vite and precached by the service worker; resolved
// against this module, so they load under any base path (ADR 0027).
// `no-inline`: the embed build (library mode) would otherwise make them
// data: URLs, which a host's CSP may refuse to fetch (ADR 0032).
import affUrl from '../assets/dict/en_US.aff?url&no-inline';
import usUrl from '../assets/dict/en_US.dic?url&no-inline';
import gbUrl from '../assets/dict/en_GB.dic?url&no-inline';

/**
 * The language worker (AGENTS §4, ADR 0026): parses, checks, spells and
 * looks up citations off the main thread. All logic is in
 * language-protocol.ts and src/latex/, which are unit-tested; this file
 * only wires messages and loads the dictionaries.
 */
const scope = self as unknown as {
  addEventListener(type: 'message', fn: (e: MessageEvent) => void): void;
  postMessage(message: unknown): void;
};

const worker = createResponder();
scope.addEventListener('message', (e) => {
  const reply = worker.respond(e.data);
  if (reply) scope.postMessage(reply);
});

/** English, US and British spellings both accepted (ADR 0027). */
async function loadDictionary(): Promise<void> {
  const text = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.text();
  };
  const [aff, us, gb] = await Promise.all([
    text(affUrl),
    text(usUrl),
    text(gbUrl),
  ]);
  const dictionary = new HunspellDictionary(aff, us, gb);
  dictionary.addWords(EXTRA_WORDS);
  const reply = worker.setDictionary(dictionary);
  if (reply) scope.postMessage(reply);
}

loadDictionary().catch((error) =>
  console.warn(
    'The spelling dictionary could not load; spelling is off.',
    error
  )
);
