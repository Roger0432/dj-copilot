import assert from "node:assert/strict";
import { planTransition, remember } from "./src/transition.ts";

const a = {
  id: "a",
  duration: 120,
  bpm: 120,
  key: "3A",
  bars: Array.from({ length: 60 }, (_, i) => i * 2),
  peaks: Array(720).fill(0.55),
  sections: { intro: 0, verse: 20, drop: 40, outro: 100 },
};
const b = { ...a, id: "b" };
const pick = (mode, seed = 1, recent = [], choice) =>
  planTransition(a, b, choice, { mode, seed, recent });
const exact = pick("precise");
let history = [];
for (let i = 0; i < 8; i++) history = remember(history, a, b, exact);
assert.equal(history.length, 6);
assert.deepEqual(pick("precise", 194, history), exact);
assert.deepEqual(pick("natural"), pick("natural"));
assert.notEqual(pick("natural", 1, history).style, exact.style);
assert.equal(pick("party").style, "drop");
const options = new Set();
for (let i = 1; i <= 128; i++) {
  const p = pick("creative", i * 32771);
  assert(a.bars.includes(p.bar) && b.bars.includes(p.offset));
  options.add(p.style);
  const forced = pick("creative", i, history, { style: "vinyl", bars: 8 });
  assert.equal(forced.style, "vinyl");
  assert.equal(forced.bars, 8);
}
assert(options.size >= 3);
const singing = { model: "effnet-voice-v1", voice: Array(60).fill(100) };
const intro = { model: singing.model, voice: [100, 100, ...Array(58).fill(0)] };
const adjustment = planTransition(
  { ...a, ai: singing },
  { ...b, ai: intro },
  { style: "smooth", bars: 4 },
  { mode: "precise", seed: 0, recent: [] },
);
assert.equal(adjustment.offset, 4);
assert.match(adjustment.reason, /veus/);
console.log("Modes, memory, overrides and vocal overlap OK");
