/**
 * Dictation (#242, ADR 0085) as an extension: off until the author turns it
 * on, which downloads the speech model. A frame has neither a microphone
 * nor WebAssembly (ADR 0069), so it is the app's own code. Pure.
 */
import type { DictationController } from '../../dictation/controller.ts';
import type { Shipped } from '../controller.ts';
import { builtinRunner } from './runner.ts';

export const DICTATION_ID = 'dictation';

export const dictationExtension = (
  dictation: Pick<DictationController, 'store' | 'toggle'>
): Shipped => ({
  json: {
    id: DICTATION_ID,
    name: 'Dictation',
    version: '1.0.0',
    api: '1.0',
    publisher: 'LaTeX Emulator',
    description:
      'Speak, and your words are written at the cursor, in English. Turning it on downloads a speech model once (36 MB). It uses the microphone only while you dictate, and what you say never leaves this device.',
    permissions: { document: 'edit' },
    commands: [
      {
        id: 'toggle',
        title: 'Start or stop dictation',
        about: 'Speak and it is written at the cursor: microphone voice speech',
      },
    ],
  },
  code: async () => '',
  off: true,
  builtin: () =>
    builtinRunner({
      toggle() {
        const { phase } = dictation.store.getState();
        void dictation.toggle();
        const message = {
          off: '',
          missing: 'Downloading the speech model first.',
          downloading: 'The speech model is still downloading.',
          ready: 'Starting dictation.',
          starting: 'Dictation stopped.',
          listening: 'Dictation stopped.',
          finishing: 'Writing the last of it. Try again in a moment.',
        }[phase];
        return { message, edits: [] };
      },
    }),
});
