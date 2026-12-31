import type { ModelBytes } from './model.ts';
import type { SpeechEvent } from './transcript.ts';

/** Between the page and dictation.worker.ts. */
export type ToWorker =
  | { type: 'load'; files: ModelBytes }
  | { type: 'start'; words: string[] }
  | { type: 'audio'; pcm: Float32Array<ArrayBuffer> }
  | { type: 'stop' };

export type FromWorker =
  | { type: 'loaded' }
  | { type: 'heard'; events: SpeechEvent[] }
  /** All that was said has been heard. */
  | { type: 'stopped' }
  | { type: 'failed'; message: string };
