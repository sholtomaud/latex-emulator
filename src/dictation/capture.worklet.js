/**
 * The microphone's sound for the speech model (ADR 0085): the first channel
 * at 16 kHz, in pieces of 0.1 s. The device keeps its own rate, since some
 * browsers can't open it at another. Plain JavaScript: an audio worklet's
 * file is loaded as it is.
 */
const RATE = 16_000;
const PIECE = 1600;

class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.piece = new Float32Array(PIECE);
    this.filled = 0;
    this.sum = 0;
    this.count = 0;
    this.phase = 0;
    this.last = 0;
  }

  /** Each sample out is the mean of those since the one before. */
  process([input]) {
    for (const sample of input[0] ?? []) {
      this.sum += sample;
      this.count++;
      this.phase += RATE;
      while (this.phase >= sampleRate) {
        this.phase -= sampleRate;
        if (this.count) this.last = this.sum / this.count;
        this.sum = 0;
        this.count = 0;
        this.add(this.last);
      }
    }
    return true;
  }

  add(sample) {
    this.piece[this.filled++] = sample;
    if (this.filled < PIECE) return;
    this.port.postMessage(this.piece, [this.piece.buffer]);
    this.piece = new Float32Array(PIECE);
    this.filled = 0;
  }
}

registerProcessor('dictation-capture', Capture);
