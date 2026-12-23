import FFT from "fft.js";
import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm";
import wasm from "../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url";
import mjs from "../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url";
env.wasm.wasmPaths = { wasm, mjs };
env.wasm.numThreads = 1;

// Same preprocessing as desktop/analyze.py: 16 kHz, Hann, 96 Slaney bands.
const fft = new FFT(512),
  output = fft.createComplexArray();
const windowFn = Float32Array.from(
  { length: 512 },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 511),
);
const bounds = Array.from({ length: 98 }, (_, i) => {
  const k = Math.log(6.4) / 27,
    m = (i * (15 + Math.log(8) / k)) / 97;
  return m < 15 ? (m * 200) / 3 : 1000 * Math.exp((m - 15) * k);
});
const filters = Array.from({ length: 96 }, (_, i) => {
  const [a, b, c] = bounds.slice(i, i + 3);
  const weights: [number, number][] = [];
  for (let j = 0; j <= 256; j++) {
    const hz = (j * 16000) / 512;
    const w = Math.min((hz - a) / (b - a), (c - hz) / (c - b));
    if (w > 0) weights.push([j, (w * 2) / (c - a)]);
  }
  return weights;
});
function patch(
  audio: Float32Array,
  start: number,
  features: Float32Array,
  index: number,
) {
  const frame = new Float32Array(512),
    power = new Float32Array(257);
  for (let t = 0; t < 128; t++) {
    for (let i = 0; i < 512; i++)
      frame[i] = (audio[start + t * 256 + i - 256] ?? 0) * windowFn[i];
    fft.realTransform(output, frame);
    for (let j = 0; j <= 256; j++)
      power[j] = output[2 * j] ** 2 + output[2 * j + 1] ** 2;
    for (const band of filters) {
      let sum = 0;
      for (const [bin, w] of band) sum += power[bin] * w;
      features[index++] = Math.log10(1 + 10000 * sum);
    }
  }
}
async function load() {
  const opts = { executionProviders: ["wasm"] };
  const encoder = await InferenceSession.create("/models/effnet.onnx", opts);
  const classifier = await InferenceSession.create("/models/voice.onnx", opts);
  return { encoder, classifier };
}
const models = load();
self.onmessage = async ({ data: audio }: MessageEvent<Float32Array>) => {
  try {
    const { encoder, classifier } = await models;
    const result: number[] = [];
    const n = Math.ceil(audio.length / 32000);
    for (let i = 0; i < n; i += 8) {
      const count = Math.min(8, n - i),
        features = new Float32Array(count * 128 * 96);
      for (let j = 0; j < count; j++)
        patch(audio, (i + j) * 32000, features, j * 128 * 96);
      const { embeddings } = await encoder.run(
        { melspectrogram: new Tensor("float32", features, [count, 128, 96]) },
        ["embeddings"],
      );
      const { activations } = await classifier.run({ embeddings }, [
        "activations",
      ]);
      for (let j = 0; j < count; j++)
        result.push(Math.round(100 * Number(activations.data[j * 2 + 1])));
    }
    self.postMessage(result);
  } catch {
    self.postMessage(null);
  }
};
