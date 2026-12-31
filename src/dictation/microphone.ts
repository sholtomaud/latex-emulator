/**
 * The microphone (ADR 0085), open only while dictating. What it hears goes
 * to the worker and nowhere else. Browser wiring, covered by e2e.
 */
// A file of its own: the app's policy lets no script come from a data: URL.
import captureUrl from './capture.worklet.js?url&no-inline';
import type { Microphone } from './controller.ts';

/** Why the browser gave no microphone, in words. */
function reason(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'The browser didn’t let the app use the microphone. Allow it in the site’s settings and try again.';
  if (name === 'NotFoundError') return 'No microphone was found.';
  if (name === 'NotReadableError')
    return 'The microphone couldn’t be opened. Another app may be using it.';
  return 'The microphone couldn’t be opened.';
}

export async function openMicrophone(
  sound: (pcm: Float32Array<ArrayBuffer>) => void,
  ended: () => void
): Promise<Microphone> {
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  const close = () => {
    for (const track of stream?.getTracks() ?? []) track.stop();
    void context?.close();
  };
  try {
    // Absent where the page isn't served securely.
    if (!navigator.mediaDevices) throw new DOMException('', 'SecurityError');
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    context = new AudioContext();
    await context.audioWorklet.addModule(captureUrl);
    const capture = new AudioWorkletNode(context, 'dictation-capture', {
      numberOfOutputs: 0,
    });
    capture.port.onmessage = (e) => sound(e.data);
    context.createMediaStreamSource(stream).connect(capture);
    // Unplugged, or its permission taken back.
    stream.getAudioTracks()[0].addEventListener('ended', ended);
    await context.resume();
    return { close };
  } catch (e) {
    close();
    throw new Error(reason(e), { cause: e });
  }
}
