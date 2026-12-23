import type { Style, Track } from "./audio";

export type Choice = { style: Style; bars: number };
export type Plan = Choice & {
  reason: string;
  bar: number;
  offset: number;
  rate: number;
};

export function compatible(a: string, b: string) {
  const distance = Math.abs(parseInt(a) - parseInt(b));
  return (
    distance === 0 ||
    (a.at(-1) === b.at(-1) && (distance === 1 || distance === 11))
  );
}

function energy(track: Track, at: number, duration: number) {
  const scale = track.peaks.length / track.duration;
  const samples = track.peaks.slice(
    Math.floor(Math.max(0, at) * scale),
    Math.ceil((at + duration) * scale),
  );
  return Math.sqrt(
    samples.reduce((sum, v) => sum + v * v, 0) / Math.max(1, samples.length),
  );
}

export function planTransition(
  a: Track,
  b: Track,
  custom?: Partial<Choice>,
): Plan {
  const ratio = a.bpm / b.bpm;
  const gap = Math.abs(ratio - 1);
  const harmonic = compatible(a.key, b.key);
  const measure = 240 / a.bpm;
  // Ignore leading/trailing silence, keeping the downbeat before the first sound.
  const firstSound =
    (b.peaks.findIndex((p) => p > 0.055) * b.duration) / b.peaks.length;
  const entry = b.bars.findLast((t) => t <= firstSound) ?? b.bars[0];
  const lastSound = a.peaks.findLastIndex((p) => p > 0.055);
  const end =
    lastSound < 0
      ? a.duration
      : ((lastSound + 1) * a.duration) / a.peaks.length;
  const tail = end - a.sections.outro;
  const intro = b.sections.verse - entry;
  const outgoing = energy(a, end - 8, 7);
  const incoming = energy(b, entry, 6);
  const drop = b.sections.drop;
  const lift = energy(b, drop, 4) - energy(b, drop - 4, 4);
  let style: Style = "smooth",
    bars = 8;
  let reason = "Ritmes i tonalitats compatibles.";
  if (
    lift > 0.13 &&
    b.bpm >= 108 &&
    drop < b.duration * 0.5 &&
    outgoing > 0.22
  ) {
    style = "drop";
    bars = 4;
    reason = "La següent pista té una pujada d’energia clara.";
  } else if (ratio > 1.18 && outgoing > 0.59 && incoming < 0.53) {
    style = "vinyl";
    bars = 4;
    reason = "Una frenada per passar a un ritme més lent.";
  } else if (
    (gap > 0.055 || !harmonic) &&
    Math.min(outgoing, incoming) < 0.31
  ) {
    bars = 4;
    reason =
      outgoing < incoming
        ? "El final s’apaga i deixa espai per a la següent pista."
        : "L’entrada suau permet una mescla curta.";
  } else if (!harmonic || gap > 0.055) {
    style = "echo";
    bars = 4;
    reason =
      gap > 0.08
        ? "Tempos allunyats. L’eco evita forçar la velocitat."
        : !harmonic
          ? "Tonalitats distants. L’eco redueix la superposició."
          : "Ritmes diferents. L’eco suavitza el canvi.";
  } else if (gap < 0.025 && Math.min(tail, intro / ratio) >= measure * 14) {
    bars = 16;
    reason = "Tempos molt propers i seccions llargues.";
  } else if (Math.min(tail, intro / ratio) < measure * 6) {
    bars = 4;
    reason = "Entrada o sortida curta.";
  }
  style = custom?.style ?? style;
  bars = custom?.bars ?? bars;
  // Avoid large pitch changes when tempos differ substantially.
  const rate = gap > 0.08 ? 1 : ratio;
  const offset = style === "drop" ? drop : entry;
  const overlap = Math.min(
    bars * measure,
    ((b.duration - offset) / rate) * 0.5,
    end * 0.55,
  );
  const target = Math.max(0, end - overlap);
  const bar = a.bars.findLast((t) => t <= target + 0.04) ?? a.bars[0];
  return { style, bars, reason, bar, offset, rate };
}
