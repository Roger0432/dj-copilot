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

function basePlan(a: Track, b: Track, custom?: Partial<Choice>): Plan {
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
export const modes = {
  precise: [
    "Precís",
    "Tria sempre la millor puntuació per a la mateixa parella.",
  ],
  natural: [
    "Natural",
    "Busca entrades fluides i evita repetir la mateixa mescla.",
  ],
  party: [
    "Festa",
    "Prioritza els drops i els canvis ràpids per mantenir l’energia.",
  ],
  creative: [
    "Creatiu",
    "Explora més combinacions de punts d’entrada, durades i efectes.",
  ],
} as const;
export type Mode = keyof typeof modes;
export type Memory = Choice & { from: string; to: string; energy: number };
type Context = {
  mode: Mode;
  recent: Memory[];
  seed: number;
  following?: Track;
};

export function remember(
  history: Memory[],
  a: Track,
  b: Track,
  p: Plan,
): Memory[] {
  return [
    ...history.slice(-5),
    {
      from: a.id,
      to: b.id,
      style: p.style,
      bars: p.bars,
      energy: energy(b, p.offset, 8),
    },
  ];
}

// Sample both clips on the same clock, weighting the middle of the fade most.
function voiceClash(a: Track, b: Track, p: Plan) {
  if (!a.ai || !b.ai || p.style === "drop") return 0;
  const length = Math.min(
    (p.bars * 240) / a.bpm,
    a.duration - p.bar,
    (b.duration - p.offset) / p.rate / 2,
    p.style === "vinyl"
      ? 1.7
      : p.style === "echo" && p.rate === 1 && a.bpm !== b.bpm
        ? 1.3
        : Infinity,
  );
  let sum = 0,
    weight = 0;
  for (let s = 0.25; s < length; s += 0.5) {
    const w = s * (length - s);
    const x = a.ai.voice[Math.floor((p.bar + s) / 2)] ?? 0;
    const y = b.ai.voice[Math.floor((p.offset + s * p.rate) / 2)] ?? 0;
    sum += w * x * y;
    weight += w;
  }
  return weight ? (sum / weight / 10000) * (length < 2 ? 0.35 : 1) : 0;
}

export function planTransition(
  a: Track,
  b: Track,
  custom?: Partial<Choice>,
  context: Context = { mode: "natural", recent: [], seed: 1 },
): Plan {
  const base = basePlan(a, b, custom);
  const { mode, following } = context;
  const precise = mode === "precise",
    party = mode === "party",
    creative = mode === "creative";
  const recent = precise ? [] : context.recent;
  const compatibleTempo = Math.abs(a.bpm / b.bpm - 1) <= 0.08;
  const blend = compatibleTempo && compatible(a.key, b.key);
  const measure = 240 / a.bpm;
  const lift =
    energy(b, b.sections.drop, 4) - energy(b, b.sections.drop - 4, 4);
  const short = Math.min(a.duration, b.duration) < measure * 12;
  const styles = new Set<Style>([base.style]);
  if (!custom?.style && !short) {
    styles.add("echo");
    if (blend) styles.add("smooth");
    if (
      b.sections.drop > 0 &&
      b.sections.drop < b.duration * 0.6 &&
      (lift > 0.06 || party || creative)
    )
      styles.add("drop");
    if (creative || a.bpm > b.bpm * 1.1) styles.add("vinyl");
  }
  // One reproducible draw per transition type. Renders, pauses and seeks don't reroll it.
  let state = context.seed >>> 0;
  const draw = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  let best = base,
    top = -Infinity;
  const clash = voiceClash(a, b, base);
  for (const style of styles) {
    const lengths = custom?.bars
      ? [custom.bars]
      : short
        ? [base.bars]
        : style === "smooth" && blend
          ? base.bars === 16 || creative
            ? [4, 8, 16]
            : [4, 8]
          : [4];
    for (const bars of lengths) {
      const p = basePlan(a, b, { style, bars });
      if (
        !custom?.bars &&
        bars !== base.bars &&
        bars * measure >
          Math.min(a.duration * 0.55, ((b.duration - p.offset) / p.rate) * 0.5)
      )
        continue;
      let score =
        style === base.style
          ? 2
          : style === "echo"
            ? 1.25
            : style === "smooth"
              ? 1
              : 0.4;
      if (bars === base.bars) score += 0.6;
      if (style === "smooth" && !compatibleTempo) score -= 2;
      if (style === "drop")
        score += Math.min(0.9, lift * 4) + (party ? 2.9 : 0);
      if (party && bars === 4) score += 0.85;
      if (!precise) {
        for (const [i, last] of recent.entries()) {
          if (last.style === style) {
            const weight = 0.52 ** (recent.length - 1 - i);
            score -= weight * (last.bars === bars ? 1.25 : 0.55);
            if (last.from === a.id && last.to === b.id) score -= 1.4;
          }
        }
        if (following && style === "echo" && !compatible(b.key, following.key))
          score -= 0.35;
        score += draw() * (creative ? 3.8 : party ? 1.5 : 1.05);
      }
      const entries =
        short || style === "drop"
          ? [p.offset]
          : b.bars.filter(
              (t) => t >= p.offset && t <= p.offset + (2.01 * 240) / b.bpm,
            );
      const exits = short
        ? [p.bar]
        : a.bars.filter((t) => t <= p.bar && t >= p.bar - 2.01 * measure);
      for (const bar of exits)
        for (const offset of entries) {
          const candidate = { ...p, bar, offset };
          const vocal = voiceClash(a, b, candidate);
          const shift = (p.bar - bar + (offset - p.offset) / p.rate) / measure;
          let value = score - vocal * 6 - shift * 0.18;
          if (!precise && !short) {
            const level = energy(b, offset, 8);
            value += draw() * (creative ? 1 : 0.32);
            if (recent.length)
              value -=
                Math.abs(recent.at(-1)!.energy - level) * (party ? 0.25 : 0.8);
            if (party) value += level;
          }
          if (value <= top) continue;
          top = value;
          let reason = base.reason;
          if (clash - vocal > 0.08) reason = "Redueix la coincidència de veus.";
          else if (style !== base.style || bars !== base.bars || shift > 0)
            reason =
              style === "drop"
                ? "Entrada directa al drop."
                : style === "vinyl"
                  ? "Frenada breu abans del canvi."
                  : style === "echo"
                    ? "Canvi amb una cua d’eco."
                    : "Fosa gradual amb intercanvi de baixos.";
          best = { ...candidate, reason };
        }
    }
  }
  return best;
}
