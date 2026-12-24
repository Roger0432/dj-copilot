import { memo, useMemo, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AudioLines,
  Library,
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Waves,
  Zap,
  Disc3,
  Radio,
  ArrowRightLeft,
  Sparkles,
  Plus,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  LogOut,
  Music2,
  History,
} from "lucide-react";
import { Mixer, smartOrder, type Track } from "./audio";
import { Lyrics } from "./Lyrics";
import { Cover, artwork } from "./Cover";
import { Login } from "./Cloud";
import { LibraryPage } from "./LibraryPage";
import {
  planTransition,
  remember,
  type Choice,
  type Memory,
} from "./transition";
import { EffectsPanel } from "./EffectsPanel";
import { neutral, type Effects } from "./effects";
import { QueuePanel } from "./QueuePanel";
import type { Change } from "./catalog";
import "@fontsource-variable/manrope";
import "./style.css";
import "./library.css";
import "./queue.css";

const styles = [
  ["smooth", "Mescla suau", Waves],
  ["drop", "De festa", Zap],
  ["echo", "Amb eco", Radio],
  ["vinyl", "Frenada de vinil", Disc3],
] as const;
const fmt = (n: number) =>
  Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
const sections = ["Intro", "Estrofa", "Drop", "Outro"];
const palette = ["#56d8e6", "#a185ff", "#ff759f", "#ffc471"];
const Peaks = memo(function Peaks({ track: t }: { track: Track }) {
  const points = Object.values(t.sections);
  const paths = palette.map(() => "");
  t.peaks.forEach((v, i) => {
    const section = Math.max(
      0,
      points.findLastIndex((s) => s <= (i * t.duration) / t.peaks.length),
    );
    const h = Math.round(3 + v * 75);
    paths[section] += "M" + (i + 0.5) + " " + (40 - h / 2) + "v" + h;
  });
  return (
    <svg viewBox={"0 0 " + t.peaks.length + " 80"} preserveAspectRatio="none">
      {paths.map((d, i) => (
        <path key={i} d={d} stroke={palette[i]} strokeWidth=".88" />
      ))}
    </svg>
  );
});
function Wave({
  track: t,
  time: initial,
  mixer,
  playing,
  seek,
  locked,
}: {
  track: Track;
  time: number;
  mixer: Mixer | null;
  playing: boolean;
  seek: (s: number) => void;
  locked: boolean;
}) {
  const points = Object.values(t.sections);
  const [time, tick] = useState(initial);
  useEffect(() => {
    function update() {
      const active =
        mixer?.incoming?.track.id === t.id ? mixer.incoming : mixer?.active;
      tick(
        mixer && active?.track.id === t.id
          ? Math.min(t.duration, active.position(mixer.ctx.currentTime))
          : initial,
      );
    }
    update();
    if (!playing) return;
    const id = setInterval(update, 100);
    return () => clearInterval(id);
  }, [mixer, t, playing, initial]);
  const [preview, setPreview] = useState<number>();
  useEffect(() => setPreview(undefined), [t.id]);
  const display = preview ?? time;
  const active =
    mixer?.incoming?.track.id === t.id ? mixer.incoming : mixer?.active;
  const now = mixer?.ctx.currentTime ?? 0;
  const accent = active?.events.find((e) => e.at <= now && now < e.end);
  const percent = (n: number) => (n / t.duration) * 100 + "%";
  return (
    <>
      <div className="wave">
        <div className="markers">
          {points.map((s, i) => (
            <button
              key={i}
              style={{ left: percent(s), color: palette[i] }}
              disabled={locked}
              onClick={() => seek(s)}
            >
              {sections[i]}
            </button>
          ))}
        </div>
        <div className="plot">
          <Peaks track={t} />
          <div className="elapsed" style={{ width: percent(display) }} />
          <div className="needle" style={{ left: percent(display) }} />
          <input
            type="range"
            min="0"
            max={t.duration - 0.01}
            step=".01"
            value={display}
            aria-label="Posició"
            disabled={locked}
            onChange={(e) => setPreview(+e.target.value)}
            onPointerUp={(e) => {
              seek(+e.currentTarget.value);
              setPreview(undefined);
            }}
            onPointerCancel={() => setPreview(undefined)}
            onKeyUp={(e) => {
              if (preview !== undefined) {
                seek(+e.currentTarget.value);
                setPreview(undefined);
              }
            }}
            onBlur={() => setPreview(undefined)}
          />
        </div>
        <div className="times">
          <span>{fmt(display)}</span>
          {accent && <strong>DJ · {accent.label}</strong>}
          <span>{fmt(t.duration)}</span>
        </div>
      </div>
      <Lyrics track={t} time={time} />
    </>
  );
}

function sessionMixes(): Memory[] {
  try {
    const entries = JSON.parse(sessionStorage.getItem("dj.mixes") ?? "[]");
    if (Array.isArray(entries))
      return entries
        .filter(
          (p) =>
            p &&
            Number.isFinite(p.energy) &&
            styles.some(([key]) => key === p.style),
        )
        .slice(-6);
  } catch {}
  return [];
}
function newSeed() {
  return Math.floor(Math.random() * 2 ** 32);
}

function App() {
  const [cloud, setCloud] = useState(false),
    [login, setLogin] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]),
    [requests, setOrder] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false),
    [busy, setBusy] = useState(false);
  const [time, setTime] = useState(0);
  const [effects, setEffects] = useState(neutral);
  function updateEffects(value: Effects) {
    setEffects(value);
    mixer.current?.effects.set(value);
  }
  const [volume, setVolume] = useState(0.78);
  const [automatic, setAutomatic] = useState(true);
  const [choice, setChoice] = useState<Partial<Choice>>();
  const [generation, setGeneration] = useState(0);
  const [scheduled, setScheduled] = useState<number>();
  const [autoError, setAutoError] = useState("");
  const [mixing, setMixing] = useState(false),
    [library, setLibrary] = useState(location.pathname === "/biblioteca");
  const [notice, setNotice] = useState(""),
    [online, setOnline] = useState(false);
  const mixer = useRef<Mixer | null>(null),
    initialized = useRef(false);
  const revision = useRef(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const current = tracks.find((t) => t.id === requests[0]);
  const order = useMemo(() => {
    const last = tracks.find((t) => t.id === requests.at(-1));
    if (!current || !last || requests.length >= 4) return requests;
    const used = new Set([...requests, ...removed]);
    const pool = tracks.filter((t) => !t.error && !used.has(t.id));
    const recent = new Set(
      history.slice(0, Math.min(5, Math.max(0, pool.length - 1))),
    );
    const fresh = pool.filter((t) => !recent.has(t.id));
    const tail = smartOrder(last, fresh, 4 - requests.length);
    // Keep a two-track library playing even after a manual removal.
    if (!tail.length && requests.length === 1) {
      const fallback = tracks.find((t) => !t.error && t.id !== current.id);
      if (fallback) tail.push(fallback);
    }
    return [...requests, ...tail.map((t) => t.id)];
  }, [tracks, current, requests, history, removed]);
  function enqueue(ids: string[], first = false) {
    setOrder((prev) => {
      const fixed = mixing ? 2 : 1;
      const front = prev.slice(0, fixed),
        rest = prev.slice(fixed);
      return [
        ...new Set(first ? [...front, ...ids, ...rest] : [...prev, ...ids]),
      ];
    });
  }
  function removeQueued(id: string) {
    setRemoved((prev) => [...prev, id]);
    setOrder((prev) => prev.filter((item) => item !== id));
  }
  const next = tracks.find((t) => t.id === order[1]),
    locked = mixing || busy;
  const [entered, setEntered] = useState(false);
  const shown = entered && next ? next : current;
  const [recent, setRecent] = useState(sessionMixes);
  const [seed, setSeed] = useState(newSeed);
  const following = tracks.find((t) => t.id === order[2]);
  useEffect(() => {
    try {
      sessionStorage.setItem("dj.mixes", JSON.stringify(recent));
    } catch {}
  }, [recent]);
  const plan = useMemo(
    () =>
      current && next
        ? planTransition(current, next, choice, {
            mode: "creative",
            recent,
            seed,
            following,
          })
        : undefined,
    [current, next, choice, recent, seed, following],
  );
  const style = plan?.style ?? "smooth",
    bars = plan?.bars ?? 8;
  useEffect(() => {
    const m = mixer.current;
    const active = m?.active;
    setScheduled(undefined);
    setAutoError("");
    if (
      !m ||
      !active ||
      active.track.id !== current?.id ||
      !next ||
      !plan ||
      !automatic ||
      mixing
    )
      return;
    let cancelled = false;
    m.load(next)
      .then((buffer) => {
        if (cancelled || m.active !== active || m.incoming) return;
        const bar = m.mix(next, buffer, plan, true);
        if (bar !== undefined) setScheduled(bar);
      })
      .catch(() => {
        if (!cancelled)
          setAutoError(
            "No s’ha pogut preparar la mescla. Comprova la connexió o tria una altra pista.",
          );
      });
    return () => {
      cancelled = true;
      m.cancelPending();
    };
  }, [
    generation,
    current?.id,
    next?.id,
    style,
    bars,
    plan?.bar,
    plan?.offset,
    plan?.rate,
    automatic,
    mixing,
  ]);

  useEffect(() => {
    let remote = false,
      disposed = false,
      fetching = false;
    async function refresh() {
      if (remote || fetching) return;
      const version = revision.current;
      fetching = true;
      try {
        const res = await fetch("/api/tracks");
        if (disposed) return;
        if (res.status === 401) {
          mixer.current?.stop();
          setPlaying(false);
          remote = true;
          setLogin(true);
          return;
        }
        if (!res.ok) throw Error();
        remote = res.headers.get("X-DJ-Cloud") === "1";
        setCloud(remote);
        const all: Track[] = await res.json();
        if (disposed || revision.current !== version) return;
        setOnline(true);
        setTracks((prev) =>
          JSON.stringify(prev) === JSON.stringify(all) ? prev : all,
        );
        const valid = all.filter((t) => !t.error);
        if (!initialized.current && valid.length) {
          initialized.current = true;
          setOrder([valid[0].id]);
        } else
          setOrder((prev) =>
            prev.filter((id) => valid.some((t) => t.id === id)),
          );
      } catch {
        if (!disposed) setOnline(false);
      } finally {
        fetching = false;
        if (!disposed) setLoading(false);
      }
    }
    void refresh();
    const id = setInterval(refresh, 8000);
    return () => {
      disposed = true;
      clearInterval(id);
    };
  }, [refreshKey]);
  useEffect(() => {
    if (
      mixer.current?.active &&
      mixer.current.active.track.id !== current?.id
    ) {
      mixer.current.stop();
      setPlaying(false);
      setMixing(false);
      setEntered(false);
      setTime(0);
    }
    if (current) mixer.current?.prepare(current, next);
  }, [current, next, playing]);
  useEffect(() => {
    document.title = library ? "Biblioteca · DJ Copilot" : "DJ Copilot";
    const back = () => setLibrary(location.pathname === "/biblioteca");
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [library]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(id);
  }, [notice]);
  // Some mobile browsers leave the audio clock interrupted after a call
  // or screen lock. Resume only if the user still expects playback.
  useEffect(() => {
    const m = mixer.current;
    if (!playing || !m) return;
    const recover = () => {
      if (document.hidden || !m.active || m.ctx.state === "running") return;
      void m.resume().catch(() => {
        setPlaying(false);
        setNotice("Prem Reprodueix per reprendre l’àudio");
      });
    };
    document.addEventListener("visibilitychange", recover);
    window.addEventListener("pageshow", recover);
    return () => {
      document.removeEventListener("visibilitychange", recover);
      window.removeEventListener("pageshow", recover);
    };
  }, [playing]);
  function navigate(show: boolean) {
    window.history.pushState(null, "", show ? "/biblioteca" : "/");
    setLibrary(show);
    window.scrollTo(0, 0);
  }
  function changeCatalog(change: Change) {
    revision.current++;
    if (change.action === "add") {
      const t = change.track;
      initialized.current = true;
      setTracks((prev) => [...prev.filter((x) => x.id !== t.id), t]);
      setOrder((prev) => (prev.length ? prev : [t.id]));
      return;
    }
    if (change.action === "edit") {
      const { id, title, artist, folder, genre } = change;
      setTracks((prev) =>
        prev.map((t) =>
          t.id === id ? { ...t, title, artist, folder, genre } : t,
        ),
      );
      return;
    }
    const ids = new Set(change.ids);
    if (change.action === "move") {
      setTracks((prev) =>
        prev.map((t) => (ids.has(t.id) ? { ...t, folder: change.folder } : t)),
      );
      return;
    }
    setTracks((prev) => prev.filter((t) => !ids.has(t.id)));
    setOrder((prev) => prev.filter((id) => !ids.has(id)));
    setHistory((prev) => prev.filter((id) => !ids.has(id)));
  }
  useEffect(() => {
    if (!order.length && tracks.length) {
      const first = tracks.find((t) => !t.error);
      if (first) setOrder([first.id]);
    }
  }, [order.length, tracks]);
  function connect() {
    const m = (mixer.current ??= new Mixer());
    if (!m.active) {
      m.master.gain.value = volume;
      m.effects.set(effects);
    }
    return m;
  }
  async function run(action: (m: Mixer) => Promise<void>) {
    setBusy(true);
    try {
      await action(connect());
    } catch (e) {
      if (!mixer.current?.active) {
        void mixer.current?.pause();
        setPlaying(false);
      }
      setNotice(e instanceof Error ? e.message : "Error de reproducció");
    } finally {
      setBusy(false);
    }
  }
  function start(t: Track, offset = 0, autoplay = true, change?: () => void) {
    void run(async (m) => {
      if (autoplay && (!playing || m.ctx.state !== "running")) await m.resume();
      else if (!autoplay) await m.pause();
      const buffer = await m.load(t);
      m.play(t, buffer, offset);
      setGeneration((n) => n + 1);
      change?.();
      setPlaying(autoplay);
      setTime(offset);
    });
  }
  function advance() {
    setHistory((h) => [order[0], ...h.slice(0, 99)]);
    setRemoved([]);
    setOrder((q) => [next!.id, ...q.slice(1).filter((id) => id !== next!.id)]);
  }
  function skip() {
    if (next) start(next, 0, true, advance);
  }
  function previous() {
    const prev = tracks.find((t) => t.id === history[0]);
    const m = mixer.current;
    if (!prev || (m?.active?.position(m.ctx.currentTime) ?? time) > 3)
      start(current!, 0, playing);
    else
      start(prev, 0, true, () => {
        setHistory((h) => h.slice(1));
        setOrder((q) => [prev.id, ...q.filter((id) => id !== prev.id)]);
      });
  }
  if (mixer.current) {
    const m = mixer.current;
    m.onStart = () => {
      if (m.incoming) enqueue([m.incoming.track.id], true);
      setMixing(true);
      setEntered(true);
    };
    m.onFinish = () => {
      if (next) {
        m.active = undefined;
        skip();
      } else {
        m.active = undefined;
        void m.pause();
        setPlaying(false);
        setTime(0);
      }
    };
    m.onChange = (from, to, played) => {
      setRecent((prev) => remember(prev, from, to, played));
      setSeed(newSeed());
      advance();
      setEntered(false);
      setMixing(false);
      setTime(m.active!.position(m.ctx.currentTime));
    };
  }
  function toggle() {
    if (!mixer.current?.active) return start(current!, time);
    void run(async (m) => {
      if (playing) await m.pause();
      else await m.resume();
      setPlaying(!playing);
    });
  }
  function mix() {
    if (!next || !current || !plan) return;
    void run(async (m) => {
      if (!playing || m.ctx.state !== "running") await m.resume();
      const [a, b] = await Promise.all([m.load(current), m.load(next)]);
      if (!m.active) m.play(current, a, time);
      setPlaying(true);
      if (
        m.active?.track.id === current.id &&
        m.mix(next, b, plan) !== undefined
      ) {
        enqueue([next.id], true);
        setMixing(true);
      }
    });
  }
  function adjust(v: number) {
    setVolume(v);
    if (mixer.current)
      mixer.current.master.gain.setTargetAtTime(
        v,
        mixer.current.ctx.currentTime,
        0.015,
      );
  }
  function art(t: Track) {
    return <Cover track={t} />;
  }
  function metadata(t: Track) {
    return (
      <span className="meta">
        <b>{Math.round(t.bpm)} BPM</b>
        <b>{t.key}</b>
      </span>
    );
  }
  useEffect(() => {
    if (!("mediaSession" in navigator) || !shown || login) return;
    const session = navigator.mediaSession;
    let live = true;
    function publish(url: string) {
      if (!live || !shown || typeof MediaMetadata === "undefined") return;
      session.metadata = new MediaMetadata({
        title: shown.title,
        artist: shown.artist,
        artwork: url
          ? [{ src: url }]
          : [{ src: location.origin + "/favicon.svg", type: "image/svg+xml" }],
      });
    }
    publish("");
    void artwork(shown).then(publish);
    return () => {
      live = false;
      session.metadata = null;
    };
  }, [shown, login]);
  useEffect(() => {
    if (!("mediaSession" in navigator) || !shown || login) return;
    const session = navigator.mediaSession;
    session.playbackState = playing
      ? "playing"
      : mixer.current?.active
        ? "paused"
        : "none";
    const actions: Partial<
      Record<MediaSessionAction, MediaSessionActionHandler>
    > = {
      play: () => {
        if (!playing && !busy) toggle();
      },
      pause: () => {
        if (playing && !busy) toggle();
      },
      nexttrack: next && !locked ? skip : undefined,
      previoustrack: !locked ? previous : undefined,
      seekto: !locked
        ? ({ seekTime }) => {
            if (seekTime != null)
              start(
                shown,
                Math.max(0, Math.min(shown.duration - 0.01, seekTime)),
                playing,
              );
          }
        : undefined,
    };
    for (const action of Object.keys(actions) as MediaSessionAction[]) {
      try {
        session.setActionHandler(action, actions[action] ?? null);
      } catch {}
    }
    const m = mixer.current;
    const deck = entered ? m?.incoming : m?.active;
    if (m && deck && shown.duration > 0)
      session.setPositionState?.({
        duration: shown.duration,
        position: Math.min(shown.duration, deck.position(m.ctx.currentTime)),
        playbackRate: 1,
      });
    else session.setPositionState?.();
  });
  function playTrack(t: Track) {
    start(t, 0, true, () => {
      if (current) setHistory((prev) => [current.id, ...prev]);
      setRemoved([]);
      setOrder((prev) => [t.id, ...prev.slice(1).filter((id) => id !== t.id)]);
    });
  }
  if (login) return <Login />;
  return (
    <main>
      <header>
        <div className="logo">
          <AudioLines strokeWidth={3} /> DJ Copilot
        </div>
        <div className={"status " + (online ? "" : "offline")}>
          <i />
          {online ? "Servidor connectat" : "Sense connexió"}
        </div>
        <button className="library" onClick={() => navigate(!library)}>
          {library ? (
            <>
              <SlidersHorizontal size={18} /> Mesclador
            </>
          ) : (
            <>
              <Library size={18} /> Biblioteca
            </>
          )}
        </button>
        {cloud && library && (
          <button
            className="sign-out"
            aria-label="Tanca la sessió"
            title="Tanca la sessió"
            onClick={async () => {
              try {
                const res = await fetch("/api/session", { method: "DELETE" });
                if (!res.ok) throw Error();
                sessionStorage.removeItem("dj.mixes");
                location.reload();
              } catch {
                setNotice("No s’ha pogut tancar la sessió. Torna-ho a provar.");
              }
            }}
          >
            <LogOut size={18} />
          </button>
        )}
      </header>
      {library ? (
        <LibraryPage
          tracks={tracks}
          order={requests}
          cloud={cloud}
          loading={loading}
          online={online}
          playing={playing}
          locked={locked}
          toggle={toggle}
          notify={setNotice}
          onChange={changeCatalog}
          refresh={() => setRefreshKey((n) => n + 1)}
          remove={removeQueued}
          enqueue={enqueue}
          play={playTrack}
        />
      ) : current && shown ? (
        <>
          <section className="player">
            {art(shown)}
            <div className="info">
              <strong className="live">
                <AudioLines size={16} />{" "}
                {mixing
                  ? "EN TRANSICIÓ"
                  : playing
                    ? "SONANT ARA"
                    : "PISTA ACTUAL"}
              </strong>
              <h1>{shown.title}</h1>
              <p>{shown.artist}</p>
              {metadata(shown)}
            </div>
            <Wave
              track={shown}
              time={time}
              mixer={mixer.current}
              playing={playing}
              locked={locked}
              seek={(s) => start(current, s, playing)}
            />
            <div className="controls">
              <button
                aria-label="Anterior"
                disabled={locked}
                onClick={previous}
              >
                <SkipBack fill="currentColor" />
              </button>
              <button
                className="play"
                disabled={busy}
                aria-label={playing ? "Pausa" : "Reprodueix"}
                onClick={toggle}
              >
                {playing ? (
                  <Pause fill="currentColor" />
                ) : (
                  <Play fill="currentColor" />
                )}
              </button>
              <button
                aria-label="Següent"
                disabled={locked || !next}
                onClick={skip}
              >
                <SkipForward fill="currentColor" />
              </button>
              <div className="volume">
                <button
                  aria-label="Silenci"
                  onClick={() => adjust(volume ? 0 : 0.78)}
                >
                  {volume ? <Volume2 size={19} /> : <VolumeX size={19} />}
                </button>
                <input
                  aria-label="Volum"
                  type="range"
                  min="0"
                  max="1"
                  step=".01"
                  value={volume}
                  onChange={(e) => adjust(+e.target.value)}
                />
              </div>
            </div>
          </section>
          <nav className="dock" aria-label="Accés ràpid">
            <button
              onClick={() => document.getElementById("songs")?.scrollIntoView()}
            >
              <Music2 size={16} />
              Pistes
            </button>
            <button
              onClick={() =>
                document.getElementById("up-next")?.scrollIntoView()
              }
            >
              Cua · {order.length - 1}
            </button>
            <button
              onClick={() =>
                document.getElementById("effects")?.scrollIntoView()
              }
            >
              <SlidersHorizontal size={15} /> FX
            </button>
            <button disabled={locked || !next} onClick={mix}>
              <ArrowRightLeft size={16} /> Mescla
            </button>
          </nav>
          <div className="columns">
            <QueuePanel
              tracks={tracks}
              order={order}
              manual={requests.length}
              locked={locked}
              enqueue={enqueue}
              play={playTrack}
              removeQueued={removeQueued}
              reorder={setOrder}
              notify={setNotice}
            />
            <div id="effects" className="console">
              <EffectsPanel value={effects} change={updateEffects} />

              <section className="transition">
                <div className="row transition-head">
                  <h2>
                    <ArrowRightLeft />
                    Transició
                  </h2>
                  <button
                    role="switch"
                    aria-checked={automatic}
                    aria-label="Mescla automàtica"
                    className="auto-toggle"
                    disabled={locked}
                    onClick={() => setAutomatic(!automatic)}
                  >
                    <i />
                    {automatic ? "Automàtica" : "Manual"}
                  </button>
                </div>
                <div
                  className="styles"
                  role="group"
                  aria-label="Tipus de transició"
                >
                  <button
                    disabled={locked}
                    aria-pressed={!choice}
                    onClick={() => setChoice(undefined)}
                  >
                    <Sparkles /> DJ automàtic
                  </button>
                  {styles.map(([key, label, Icon]) => (
                    <button
                      key={key}
                      disabled={locked}
                      aria-pressed={choice?.style === key}
                      onClick={() => setChoice({ style: key })}
                    >
                      <Icon />
                      {label}
                    </button>
                  ))}
                </div>
                {next && plan ? (
                  <div className="proposal">
                    <p>
                      <Sparkles size={16} /> <b>{next.title}</b>
                    </p>
                    <small>
                      {mixing
                        ? "Transició en curs"
                        : !automatic
                          ? "Prem el botó per mesclar al següent compàs."
                          : autoError ||
                            (scheduled === undefined && playing
                              ? "Preparant la mescla…"
                              : "Mescla a " +
                                fmt(Math.round(scheduled ?? plan.bar)) +
                                " · " +
                                (choice
                                  ? "Durada ajustada al ritme."
                                  : plan.reason))}
                    </small>
                  </div>
                ) : (
                  <p className="no-plan">
                    Afegeix una pista per preparar la transició.
                  </p>
                )}
                {recent.length > 0 && (
                  <div className="mix-memory">
                    <History size={14} /> <span>Últimes mescles</span>
                    {recent.map(({ style, bars }, i) => {
                      const [, name, Icon] = styles.find(
                        ([key]) => key === style,
                      )!;
                      return (
                        <Icon
                          size={15}
                          key={i}
                          aria-label={name + " · " + bars + " compassos"}
                        />
                      );
                    })}
                    <button
                      disabled={locked}
                      onClick={() => setRecent([])}
                      aria-label="Esborra la memòria de sessió"
                    >
                      Esborra
                    </button>
                  </div>
                )}
                <button
                  className="cta"
                  disabled={locked || !next}
                  onClick={mix}
                >
                  <AudioLines />
                  {mixing
                    ? "Mesclant amb " + next?.title
                    : busy
                      ? "Carregant…"
                      : next
                        ? "Mescla al següent compàs"
                        : "Afegeix una pista a la cua"}
                </button>
              </section>
            </div>
          </div>
        </>
      ) : (
        <section className="empty">
          <Music2 />
          {loading ? (
            <h2>Carregant la biblioteca…</h2>
          ) : !online ? (
            <>
              <h2>No s’ha pogut connectar amb el servidor</h2>
              <button
                className="cta"
                onClick={() => setRefreshKey((n) => n + 1)}
              >
                Torna-ho a provar
              </button>
            </>
          ) : cloud ? (
            <>
              <h2>La teva biblioteca és buida</h2>
              <p>Tria fitxers o una carpeta per començar a mesclar.</p>
              <button className="cta" onClick={() => navigate(true)}>
                <Plus /> Puja música
              </button>
            </>
          ) : (
            <>
              <h2>
                {online
                  ? "Biblioteca buida o en anàlisi"
                  : "Connectant amb el servidor…"}
              </h2>
              <p>Desa fitxers MP3, WAV o FLAC a music/.</p>
            </>
          )}
        </section>
      )}
      {notice && <div role="status">{notice}</div>}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
