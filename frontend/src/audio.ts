import type { Plan } from "./transition";
export type Track = {
  id: string;
  artist: string;
  title: string;
  folder?: string;
  key: string;
  bpm: number;
  duration: number;
  beats: number[];
  bars: number[];
  peaks: number[];
  ai?: { model: "effnet-voice-v1"; voice: number[] };
  hasLyrics?: boolean;
  demo: boolean;
  error?: string;
  sections: { intro: number; verse: number; drop: number; outro: number };
};
export type Style = "smooth" | "drop" | "echo" | "vinyl";

export function smartOrder(current: Track, queue: Track[]) {
  const rest = [...queue],
    sorted: Track[] = [];
  while (rest.length) {
    const score = (t: Track) => {
      const d = Math.abs(parseInt(t.key) - parseInt(current.key));
      const distance = Math.min(d, 12 - d);
      const same = t.key.at(-1) === current.key.at(-1);
      return (
        Math.abs(Math.log(t.bpm / current.bpm)) * 100 +
        (distance === 0
          ? same
            ? 0
            : 1
          : distance === 1 && same
            ? 1
            : 7 + distance)
      );
    };
    rest.sort((a, b) => score(a) - score(b));
    current = rest.shift()!;
    sorted.push(current);
  }
  return sorted;
}

function deck(
  ctx: AudioContext,
  out: AudioNode,
  track: Track,
  buffer: AudioBuffer,
  start: number,
  offset: number,
  rate = 1,
  release = start,
) {
  const source = ctx.createBufferSource(),
    gain = ctx.createGain();
  const band = (type: BiquadFilterType, hz: number) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    return node;
  };
  const bass = band("lowshelf", 240),
    mid = band("peaking", 1200),
    high = band("highshelf", 6000);
  source.connect(bass).connect(mid).connect(high).connect(gain).connect(out);
  source.buffer = buffer;
  source.playbackRate.setValueAtTime(rate, start);
  const recovery = rate === 1 ? 0 : 240 / track.bpm;
  if (recovery) {
    source.playbackRate.setValueAtTime(rate, release);
    source.playbackRate.linearRampToValueAtTime(1, release + recovery);
  }
  source.start(start, offset);
  // Integral of the linear tempo ramp, in source seconds.
  function position(time: number) {
    const elapsed = Math.max(0, time - start);
    if (!recovery) return offset + elapsed;
    const dt = Math.max(0, time - release),
      ramp = Math.min(dt, recovery);
    return (
      offset +
      rate * (elapsed - dt + ramp) +
      ((1 - rate) * ramp * ramp) / (2 * recovery) +
      dt -
      ramp
    );
  }
  return {
    source,
    gain: gain.gain,
    bass: bass.gain,
    mid: mid.gain,
    high: high.gain,
    track,
    position,
    stable: release + recovery,
    dominantAt: start,
  };
}

export class Mixer {
  ctx = new AudioContext({ latencyHint: "playback" });
  master = this.ctx.createGain();
  active?: ReturnType<typeof deck>;
  incoming?: ReturnType<typeof deck>;
  cache = new Map<string, Promise<AudioBuffer>>();
  private downloads = new Map<string, AbortController>();
  private pending?: { start: number; undo: () => void };
  onStart = () => {};
  cancelPending() {
    if (!this.pending || this.ctx.currentTime >= this.pending.start) return;
    this.pending.undo();
    this.pending = undefined;
    this.incoming = undefined;
  }
  onFinish = () => {};
  onChange: (from: Track, to: Track, plan: Plan) => void = () => {};
  stop() {
    this.cancelPending();
    this.pending = undefined;
    for (const deck of [this.active, this.incoming]) {
      if (!deck) continue;
      deck.source.onended = null;
      deck.source.stop();
    }
    this.incoming = this.active = undefined;
    for (const controller of this.downloads.values()) controller.abort();
    this.downloads.clear();
    this.cache.clear();
  }
  constructor() {
    this.master.gain.value = 0.78;
    this.master.connect(this.ctx.destination);
  }
  load(t: Track) {
    const cached = this.cache.get(t.id);
    if (cached) return cached;
    const controller = new AbortController();
    this.downloads.set(t.id, controller);
    const loading = fetch("/api/audio/" + t.id, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error("No s’ha pogut carregar la pista");
        const bytes = await r.arrayBuffer();
        controller.signal.throwIfAborted();
        return this.ctx.decodeAudioData(bytes);
      })
      .finally(() => {
        if (this.downloads.get(t.id) === controller)
          this.downloads.delete(t.id);
      })
      .catch((e) => {
        if (this.cache.get(t.id) === loading) this.cache.delete(t.id);
        throw e;
      });
    this.cache.set(t.id, loading);
    return loading;
  }
  prepare(current: Track, next?: Track) {
    for (const id of this.cache.keys())
      if (id !== current.id && id !== next?.id) {
        this.downloads.get(id)?.abort();
        this.cache.delete(id);
      }
    if (next) void this.load(next).catch(() => {});
  }
  play(t: Track, buffer: AudioBuffer, offset: number) {
    this.cancelPending();
    if (this.incoming) throw Error("La transició ja ha començat");
    const start = this.ctx.currentTime + 0.025;
    const old = this.active;
    if (old) {
      old.source.onended = null;
      old.gain.cancelScheduledValues(start);
      old.gain.setValueAtTime(1, start);
      old.gain.linearRampToValueAtTime(0, start + 0.012);
      old.source.stop(start + 0.012);
    }
    this.active = deck(this.ctx, this.master, t, buffer, start, offset);
    if (old) {
      this.active.gain.setValueAtTime(0, start);
      this.active.gain.linearRampToValueAtTime(1, start + 0.012);
    }
    this.active.source.onended = () => this.onFinish();
  }
  mix(next: Track, buffer: AudioBuffer, plan: Plan, automatic = false) {
    this.cancelPending();
    if (this.incoming || !this.active) return;
    const { style, bars, rate, offset } = plan;
    const a = this.active!,
      ctx = this.ctx;
    const earliest = Math.max(ctx.currentTime + 0.1, a.stable + 0.01);
    const pos = a.position(earliest);
    const bar =
      a.track.bars.find(
        (b) => b >= pos && (!automatic || b >= plan.bar - 0.001),
      ) ?? (automatic ? pos : undefined);
    if (bar === undefined)
      throw Error("Ja no queda cap compàs. Passa a la següent pista.");
    const start = earliest + bar - pos;

    const length = Math.min(
      (bars * 240) / a.track.bpm,
      a.track.duration - bar - 0.03,
      ((next.duration - offset) / rate) * 0.5,
    );
    if (length < 0.35) throw Error("No queda prou temps per mesclar");
    const end = start + length;
    let clearEcho: (() => void) | undefined;
    const cut = style === "drop";
    const b = (this.incoming = deck(
      ctx,
      this.master,
      next,
      buffer,
      start,
      offset,
      rate,
      end,
    ));
    const ramp = (
      param: AudioParam,
      from: number,
      to: number,
      t0: number,
      t1: number,
    ) => {
      param.setValueAtTime(from, t0);
      param.linearRampToValueAtTime(to, t1);
    };
    const fade =
      style === "echo" && rate === 1 && a.track.bpm !== next.bpm
        ? Math.min(1.3, length)
        : cut
          ? 0.12
          : style === "vinyl"
            ? Math.min(1.7, length)
            : length;
    b.dominantAt = start + fade / 2;
    ramp(a.gain, 1, 0, start, start + fade);
    ramp(b.gain, 0, 1, start, start + fade);
    if (style === "smooth") {
      ramp(a.bass, 0, -28, start + 0.25 * length, start + 0.54 * length);
      ramp(b.bass, -28, 0, start + 0.43 * length, start + 0.74 * length);
      ramp(a.mid, 0, -5, start, end);
      ramp(b.high, -4, 0, start, end);
    }
    if (style === "vinyl") {
      ramp(
        a.source.playbackRate,
        1,
        0.04,
        start,
        start + Math.min(1.7, length),
      );
    }
    if (style === "echo") {
      const delay = ctx.createDelay(),
        send = ctx.createGain(),
        feedback = ctx.createGain();
      // Disconnect the feedback cycle once its tail falls silent, or on reschedule.
      delay.delayTime.value = 45 / a.track.bpm;
      feedback.gain.value = 0.44;
      send.gain.value = 0;
      ramp(send.gain, 0, 0.4, start, start + 0.18);
      ramp(send.gain, 0.4, 0, start + fade * 0.6, start + fade);
      a.source.connect(send).connect(delay).connect(this.master);
      const room = ctx.createConvolver(),
        wet = ctx.createGain();
      const impulse = ctx.createBuffer(
        2,
        Math.round(ctx.sampleRate * 0.8),
        ctx.sampleRate,
      );
      for (let channel = 0; channel < 2; channel++) {
        const samples = impulse.getChannelData(channel);
        for (let i = 0; i < samples.length; i++)
          samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 3;
      }
      room.buffer = impulse;
      wet.gain.value = 0.18;
      delay.connect(room).connect(wet).connect(this.master);
      delay.connect(feedback).connect(delay);
      feedback.gain.setValueAtTime(0, end + 2);
      const tail = ctx.createConstantSource();
      tail.offset.value = 0;
      tail.connect(this.master);
      clearEcho = () => {
        tail.onended = null;
        if (ctx.currentTime < end + 3) tail.stop();
        tail.disconnect();
        a.source.disconnect(send);
        for (const node of [send, delay, feedback, room, wet])
          node.disconnect();
      };
      tail.onended = clearEcho;
      tail.start(start);
      tail.stop(end + 3);
    }
    // Schedule audio now. This silent marker only updates the UI, even if JS
    // timers are throttled in the background. Pausing freezes the same clock.
    if (automatic) {
      const marker = ctx.createConstantSource();
      marker.offset.value = 0;
      marker.connect(this.master);
      marker.onended = () => {
        marker.disconnect();
        if (this.incoming !== b) return;
        this.pending = undefined;
        this.onStart();
      };
      marker.start(start);
      marker.stop(start + 0.001);
      const finished = a.source.onended;
      this.pending = {
        start,
        undo: () => {
          marker.onended = null;
          marker.stop();
          marker.disconnect();
          b.source.stop();
          clearEcho?.();
          for (const param of [a.gain, a.bass, a.mid, a.source.playbackRate]) {
            param.cancelScheduledValues(start);
          }
          // A later stop replaces the earlier scheduled stop. Let the buffer end naturally.
          a.source.stop(ctx.currentTime + a.track.duration + 5);
          a.source.onended = finished;
        },
      };
    }
    a.source.onended = () => {
      this.pending = undefined;
      this.active = b;
      this.incoming = undefined;
      b.source.onended = () => this.onFinish();
      this.onChange(a.track, next, { ...plan, bar });
    };
    a.source.stop(end);
    return bar;
  }
}
