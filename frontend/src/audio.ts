import { rack, freestyle } from "./effects";
import { stretch } from "./tempo";
import type { Plan } from "./transition";
export type Track = {
  id: string;
  artist: string;
  title: string;
  folder?: string;
  genre?: string;
  estimated?: boolean;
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

export function smartOrder(
  current: Track,
  queue: Track[],
  limit = queue.length,
) {
  const rest = [...queue],
    sorted: Track[] = [];
  while (rest.length && sorted.length < limit) {
    const score = (t: Track) => {
      const d = Math.abs(parseInt(t.key) - parseInt(current.key));
      const distance = Math.min(d, 12 - d);
      const same = t.key.at(-1) === current.key.at(-1);
      return (
        Math.abs(Math.log(t.bpm / current.bpm)) * 100 +
        Math.abs((current.peaks.at(-30) ?? 0) - (t.peaks[30] ?? 0)) * 2 +
        (current.ai?.voice.at(-2) ?? 0) * (t.ai?.voice[1] ?? 0) * 3 +
        (current.genre && t.genre && current.genre !== t.genre ? 1 : 0) +
        (distance === 0
          ? same
            ? 0
            : 1
          : distance === 1 && same
            ? 1
            : 7 + distance)
      );
    };
    const best = rest.reduce((a, b) => (score(a) <= score(b) ? a : b));
    current = rest.splice(rest.indexOf(best), 1)[0];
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
  const source = ctx.createGain(),
    gain = ctx.createGain();
  const tail = ctx.createBufferSource();
  tail.buffer = buffer;
  tail.connect(source);
  const hz = buffer.sampleRate;
  let head: AudioBufferSourceNode | undefined;
  const recovery = rate === 1 ? 0 : 240 / track.bpm;
  if (recovery) {
    const from = Math.round(offset * hz);
    const input = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
      buffer.getChannelData(c).subarray(from),
    );
    const data = stretch(input, hz, rate, release - start, recovery);
    if (data) {
      const clip = ctx.createBuffer(input.length, data.out[0].length, hz);
      data.out.forEach((v, c) => clip.copyToChannel(v, c));
      head = ctx.createBufferSource();
      head.buffer = clip;
      head.connect(source);
      head.start(start);
      tail.start(start + clip.duration, (from + data.resume) / hz);
    } else rate = 1;
  }
  if (!head) tail.start(start, offset);
  function stop(time = 0) {
    head?.stop(time);
    tail.stop(time);
  }
  const band = (type: BiquadFilterType, hz: number) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    return node;
  };
  const bass = band("lowshelf", 240),
    mid = band("peaking", 1200),
    high = band("highshelf", 6000);
  const origin = start - offset - (rate - 1) * (release - start + recovery / 2);
  const events = freestyle(
    ctx,
    source,
    bass,
    track,
    origin,
    release + recovery,
  );
  bass.connect(mid).connect(high).connect(gain).connect(out);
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
    tail,
    stop,
    events,
    gain: gain.gain,
    bass: bass.gain,
    mid: mid.gain,
    high: high.gain,
    track,
    position,
    stable: release + recovery,
  };
}

export class Mixer {
  // Chromium's "playback" can give only 20 ms of output buffering.
  // Leave headroom for scheduling jitter. All decks share this clock.
  ctx = new AudioContext({ latencyHint: 0.08 });
  master = this.ctx.createGain();
  effects = rack(this.ctx, this.master);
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
    this.output?.pause();
    this.cancelPending();
    this.pending = undefined;
    for (const deck of [this.active, this.incoming]) {
      if (!deck) continue;
      deck.tail.onended = null;
      deck.stop();
    }
    this.incoming = this.active = undefined;
    for (const controller of this.downloads.values()) controller.abort();
    this.downloads.clear();
    this.cache.clear();
  }
  constructor() {
    this.master.gain.value = 0.78;
    // Route the actual mix through one media element on phones. Never play
    // both destinations at once (the stream adds its own output latency).
    if (
      navigator.maxTouchPoints &&
      "mediaSession" in navigator &&
      this.ctx.createMediaStreamDestination
    ) {
      const output = this.ctx.createMediaStreamDestination();
      const audio = new Audio();
      audio.srcObject = output.stream;
      this.master.connect(output);
      this.output = audio;
    } else this.master.connect(this.ctx.destination);
  }
  private output?: HTMLAudioElement;
  async resume() {
    const running = this.ctx.resume();
    if (this.output) {
      try {
        await this.output.play();
      } catch {
        this.output.srcObject = null;
        this.output = undefined;
        this.master.disconnect();
        this.master.connect(this.ctx.destination);
      }
    }
    await running;
  }
  async pause() {
    this.output?.pause();
    await this.ctx.suspend();
  }
  load(t: Track) {
    const cached = this.cache.get(t.id);
    if (cached) return cached;
    const controller = new AbortController();
    this.downloads.set(t.id, controller);
    const download = async () => {
      const r = await fetch("/api/audio/" + t.id, {
        signal: controller.signal,
        priority: "high",
      });
      if (!r.ok) throw Error("No s’ha pogut carregar la pista");
      const bytes = await r.arrayBuffer();
      controller.signal.throwIfAborted();
      const buffer = await this.ctx.decodeAudioData(bytes);
      controller.signal.throwIfAborted();
      if (buffer.duration + 1 < t.duration)
        throw Error("La pista ha arribat incompleta");
      return buffer;
    };
    const loading = download()
      .catch(() => {
        controller.signal.throwIfAborted();
        return download();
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
    const start =
      this.ctx.currentTime + Math.max(0.04, this.ctx.baseLatency || 0);
    const old = this.active;
    if (old) {
      old.tail.onended = null;
      old.gain.cancelScheduledValues(start);
      old.gain.setValueAtTime(1, start);
      old.gain.linearRampToValueAtTime(0, start + 0.012);
      old.stop(start + 0.012);
    }
    this.effects.tempo(t.bpm);
    this.active = deck(this.ctx, this.effects.input, t, buffer, start, offset);
    if (old) {
      this.active.gain.setValueAtTime(0, start);
      this.active.gain.linearRampToValueAtTime(1, start + 0.012);
    }
    this.active.tail.onended = () => this.onFinish();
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
      ) ?? pos;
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
    const b = (this.incoming = deck(
      ctx,
      this.effects.input,
      next,
      buffer,
      start,
      offset,
      rate,
      start + fade,
    ));
    // Equal-power overlap. Separate ramps can be cancelled before the downbeat.
    for (let i = 0; i <= 16; i++) {
      const angle = (i * Math.PI) / 32,
        at = start + (fade * i) / 16;
      const method = i ? "linearRampToValueAtTime" : "setValueAtTime";
      a.gain[method](Math.cos(angle), at);
      b.gain[method](Math.sin(angle), at);
    }
    if (style === "smooth") {
      ramp(a.bass, 0, -18, start + 0.38 * length, start + 0.68 * length);
      ramp(b.bass, -18, 0, start + 0.26 * length, start + 0.54 * length);
      ramp(a.mid, 0, -5, start, end);
      ramp(b.high, -4, 0, start, end);
    }
    if (style === "vinyl") {
      ramp(a.high, 0, -32, start, start + Math.min(1.7, length));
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
      a.source.connect(send).connect(delay).connect(this.effects.input);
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
        for (const node of [send, delay, feedback]) node.disconnect();
      };
      tail.onended = clearEcho;
      tail.start(start);
      tail.stop(end + 3);
    }
    // Schedule audio now. This silent marker only updates the UI, even if JS
    // timers are throttled in the background. Pausing freezes the same clock.
    {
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
      const finished = a.tail.onended;
      if (automatic)
        this.pending = {
          start,
          undo: () => {
            marker.onended = null;
            marker.stop();
            marker.disconnect();
            b.stop();
            clearEcho?.();
            for (const param of [a.gain, a.bass, a.mid, a.high]) {
              param.cancelScheduledValues(start);
            }
            // A later stop replaces the earlier scheduled stop. Let the buffer end naturally.
            a.stop(ctx.currentTime + a.track.duration + 5);
            a.tail.onended = finished;
          },
        };
    }
    a.tail.onended = () => {
      this.pending = undefined;
      this.active = b;
      this.effects.tempo(next.bpm);
      this.incoming = undefined;
      b.tail.onended = () => this.onFinish();
      this.onChange(a.track, next, { ...plan, bar });
    };
    a.stop(start + fade);
    return bar;
  }
}
