import type { Track } from "./audio";
export const neutral = { filter: 0, bass: 0, echo: 0, pulse: 0 };
export type Effects = typeof neutral;

export function rack(ctx: AudioContext, master: AudioNode) {
  const input = ctx.createGain(),
    low = ctx.createBiquadFilter(),
    high = ctx.createBiquadFilter(),
    bass = ctx.createBiquadFilter();
  low.type = "lowpass";
  high.type = "highpass";
  bass.type = "lowshelf";
  low.Q.value = high.Q.value = -3;
  bass.frequency.value = 180;
  low.frequency.value = ctx.sampleRate / 2;
  high.frequency.value = 10;
  const delay = ctx.createDelay(2),
    send = ctx.createGain(),
    pulse = ctx.createGain(),
    amount = ctx.createGain();
  const lfo = ctx.createOscillator();
  send.gain.value = amount.gain.value = 0;
  // Protect the sum during a bass boost + echo over two overlapping decks.
  const ceiling = ctx.createDynamicsCompressor();
  ceiling.threshold.value = -2;
  ceiling.knee.value = 2;
  ceiling.ratio.value = 16;
  ceiling.attack.value = 0.002;
  ceiling.release.value = 0.15;
  input
    .connect(bass)
    .connect(low)
    .connect(high)
    .connect(pulse)
    .connect(ceiling);
  high.connect(send).connect(delay).connect(ceiling);
  ceiling.connect(master);
  lfo.connect(amount).connect(pulse.gain);
  lfo.start();
  function set(fx: Effects) {
    const smooth = (param: AudioParam, value: number) =>
      param.setTargetAtTime(value, ctx.currentTime, 0.018);
    smooth(
      low.frequency,
      (ctx.sampleRate / 2) * 2 ** (Math.min(0, fx.filter) * 0.06),
    );
    smooth(high.frequency, 10 * 2 ** (Math.max(0, fx.filter) * 0.075));
    smooth(bass.gain, fx.bass);
    smooth(send.gain, fx.echo * 0.005);
    smooth(pulse.gain, 1 - fx.pulse * 0.0045);
    smooth(amount.gain, fx.pulse * 0.0045);
  }
  function tempo(bpm: number) {
    lfo.frequency.value = bpm / 30;
    delay.delayTime.value = 45 / bpm;
  }
  return { input, set, tempo };
}

// Phrase accents follow section boundaries and local energy changes.
// They use dedicated nodes so rescheduling a mix never erases an accent.
export function freestyle(
  ctx: AudioContext,
  source: AudioNode,
  out: AudioNode,
  t: Track,
  origin: number,
  stable: number,
) {
  const beat = 60 / t.bpm;
  const tone = ctx.createBiquadFilter(),
    gate = ctx.createGain();
  tone.type = "highshelf";
  tone.frequency.value = 1850;
  source.connect(tone).connect(gate).connect(out);
  const send = ctx.createGain(),
    delay = ctx.createDelay(2);
  send.gain.value = 0;
  delay.delayTime.value = beat * 0.75;
  tone.connect(send).connect(delay).connect(out);
  let last = stable;
  const power = (at: number) =>
    t.peaks[Math.floor((at * t.peaks.length) / t.duration)] ?? 0;
  const events: { at: number; end: number; label: string }[] = [];
  const phase = Math.floor(Math.random() * 3);
  for (const [i, bar] of t.bars.entries()) {
    const at = origin + bar;
    const drop = Math.abs(bar - t.sections.drop) < beat * 2;
    const verse = Math.abs(bar - t.sections.verse) < beat * 2;
    if (
      (i % 8 && !drop && !verse) ||
      at - last < beat * 12 ||
      bar >= t.sections.outro ||
      bar < beat * 8
    )
      continue;
    const before = (power(bar - beat) + power(bar - 2 * beat)) / 2;
    const lift = (power(bar) + power(bar + beat)) / 2 - before;
    if (before < 0.06) continue;
    const vocals = Math.max(
      0,
      ...(t.ai?.voice.slice(
        Math.floor((bar - 4 * beat) / 2),
        Math.ceil(bar / 2),
      ) ?? []),
    );
    const kind =
      drop || lift > 0.09 ? 0 : verse || lift < -0.07 ? 1 : (phase + i / 8) % 3;
    const start = at - beat * 4;
    if (kind === 0 || vocals > 0.5) {
      tone.gain.setValueAtTime(0, start);
      tone.gain.linearRampToValueAtTime(
        vocals > 0.5 ? -2.5 : -8,
        at - beat * 0.5,
      );
      tone.gain.linearRampToValueAtTime(0, at);
    } else if (kind === 2) {
      for (let j = 4; j > 0; j--) {
        const tick = at - (j * beat) / 2;
        gate.gain.setValueAtTime(1, tick);
        gate.gain.linearRampToValueAtTime(
          0.8 - 0.08 * (4 - j),
          tick + beat * 0.24,
        );
        gate.gain.linearRampToValueAtTime(1, tick + beat * 0.46);
      }
    }
    if (vocals <= 0.5 && kind !== 2) {
      send.gain.setValueAtTime(0, at - 2 * beat);
      send.gain.linearRampToValueAtTime(kind === 0 ? 0.18 : 0.28, at - beat);
      send.gain.linearRampToValueAtTime(0, at - 0.1 * beat);
    }
    events.push({
      at: start,
      end: at,
      label:
        vocals > 0.5
          ? "Filtre vocal"
          : kind === 2
            ? "Pols"
            : kind === 0
              ? "Filtre + eco"
              : "Eco a temps",
    });
    last = at;
  }
  return events;
}
