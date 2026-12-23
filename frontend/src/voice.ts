import type { Track } from "./audio";

type Voice = NonNullable<Track["ai"]>;
let worker: Worker | undefined;
let idle: number | undefined;

// The uploader sends one file at a time. Drop the model between batches.
export async function analyzeVoice(file: Blob): Promise<Voice> {
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
  const mono = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < mono.length; i++)
      mono[i] += data[i] / buffer.numberOfChannels;
  }
  clearTimeout(idle);
  const job = (worker ??= new Worker(
    new URL("./voice.worker.ts", import.meta.url),
    { type: "module" },
  ));
  return new Promise((resolve, reject) => {
    const stop = () => {
      job.terminate();
      worker = undefined;
    };
    const fail = () => {
      clearTimeout(timer);
      stop();
      reject(Error("Anàlisi no disponible"));
    };
    const timer = setTimeout(fail, 240000);
    job.onerror = fail;
    job.onmessage = (e) => {
      if (!Array.isArray(e.data)) return fail();
      clearTimeout(timer);
      idle = window.setTimeout(stop, 60000);
      resolve({ model: "effnet-voice-v1", voice: e.data });
    };
    job.postMessage(mono, [mono.buffer]);
  });
}
