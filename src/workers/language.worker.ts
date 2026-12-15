import { createResponder } from './language-protocol.ts';

/**
 * The language worker (AGENTS §4, ADR 0026): parses, checks and looks up
 * citations off the main thread. All logic is in language-protocol.ts,
 * which is unit-tested.
 */
const scope = self as unknown as {
  addEventListener(type: 'message', fn: (e: MessageEvent) => void): void;
  postMessage(message: unknown): void;
};

const respond = createResponder();
scope.addEventListener('message', (e) => {
  const reply = respond(e.data);
  if (reply) scope.postMessage(reply);
});
