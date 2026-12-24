// Waveform-similarity overlap-add. Only the entrance changes tempo.
// Keep the original samples inside each grain and use the same cuts for
// all channels so stereo placement and pitch survive the tempo change.
export function stretch(
  input: Float32Array[],
  hz: number,
  rate: number,
  hold: number,
  recovery: number,
) {
  const frames = Math.round((hold + recovery) * hz);
  const hop = Math.round(hz * 0.03),
    overlap = Math.round(hz * 0.012),
    radius = Math.round(hz * 0.009);

  const displacement = (i: number) => {
    const ramp = Math.max(0, i - hold * hz);
    return Math.round((rate - 1) * (i - (ramp * ramp) / (2 * recovery * hz)));
  };
  const resume = frames + displacement(frames);
  if (resume + overlap > input[0].length) return null;
  const out = input.map(() => new Float32Array(frames + overlap));
  let previous = 0;
  for (let i = 0; i < frames; i += hop) {
    const target = i + displacement(i);
    const length = Math.min(hop, frames - i);
    let at = target;
    if (i) {
      // Maximise normalized similarity with the outgoing grain. A coarse
      // scan plus a short refinement bounds the work on longer blends.
      let best = -Infinity;
      const scan = (from: number, to: number, step: number, stride: number) => {
        for (
          let x = Math.max(0, from);
          x <= Math.min(to, input[0].length - length - overlap);
          x += step
        ) {
          let cross = 0,
            power = 1e-10;
          const channel = input[0];
          for (let j = 0; j < overlap; j += stride) {
            const a = channel[previous + j],
              b = channel[x + j];
            cross += a * b;
            power += a * a + b * b;
          }
          const score =
            (2 * cross) / power - (0.012 * Math.abs(x - target)) / radius;
          if (score > best) {
            best = score;
            at = x;
          }
        }
      };
      scan(target - radius, target + radius, 6, 12);
      best = -Infinity;
      scan(at - 6, at + 6, 1, 3);
    }
    for (let c = 0; c < input.length; c++) {
      const src = input[c],
        dst = out[c];
      for (let j = 0; j < length; j++) {
        const w = i ? Math.min(1, j / overlap) : 1;
        dst[i + j] = src[previous + j] * (1 - w) + src[at + j] * w;
      }
    }
    previous = at + length;
  }
  // Fade back into the unmodified buffer without copying the entire song.
  for (let c = 0; c < input.length; c++)
    for (let j = 0; j < overlap; j++) {
      const w = j / overlap;
      out[c][frames + j] =
        input[c][previous + j] * (1 - w) + input[c][resume + j] * w;
    }
  return { out, resume: resume + overlap };
}
