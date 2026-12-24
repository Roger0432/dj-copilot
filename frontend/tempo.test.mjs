import assert from "node:assert/strict";
import { stretch } from "./src/tempo.ts";
const hz = 48000;
const signal = Float32Array.from({ length: hz * 9 }, (_, i) =>
  Math.sin((i * 2 * Math.PI * 440) / hz),
);
for (const rate of [0.92, 1.08]) {
  const {
    out: [output],
    resume,
  } = stretch([signal], hz, rate, 5, 2);
  assert.equal(resume, output.length + Math.round(hz * 6 * (rate - 1)));
  for (const second of [1, 3, 5, 6]) {
    let count = 0;
    for (let i = second * hz; i < (second + 1) * hz; i++)
      if (output[i] < 0 && output[i + 1] >= 0) count++;
    assert(Math.abs(count - 440) <= 1, "Pitch drift " + count);
  }
  assert(Math.abs(output.at(-1) - signal[resume]) < 0.07);
  console.log("Pitch held at 440 Hz, tempo", rate);
}
