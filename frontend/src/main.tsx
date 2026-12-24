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
  Crosshair,
  Leaf,
  PartyPopper,
  Shuffle,
  History,
} from "lucide-react";
import { Mixer, type Track } from "./audio";
import { Lyrics } from "./Lyrics";
import { Cover } from "./Cover";
import { Login } from "./Cloud";
import { LibraryPage } from "./LibraryPage";
import {
  modes,
  planTransition,
  remember,
  type Choice,
  type Mode,
  type Memory,
} from "./transition";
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
  return (
    <svg viewBox="0 0 720 80" preserveAspectRatio="none">
      {t.peaks.map((v, i) => {
        const h = 3 + v * 75;
        const section = points.findLastIndex(
          (s) => s <= (i * t.duration) / 720,
        );
        return (
          <rect
            key={i}
            x={i}
            width=".88"
            y={40 - h / 2}
            height={h}
            fill={palette[section]}
          />
        );
      })}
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
      const active = mixer?.active;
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
  const now = mixer?.ctx.currentTime ?? 0;
  const incoming = mixer?.incoming;
  const dominant =
    incoming && now >= incoming.dominantAt ? incoming : undefined;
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
          <div className="elapsed" style={{ width: percent(time) }} />
          <div className="needle" style={{ left: percent(time) }} />
          <input
            type="range"
            min="0"
            max={t.duration - 0.01}
            step=".01"
            value={time}
            aria-label="Posició"
            disabled={locked}
            onChange={(e) => seek(+e.target.value)}
          />
        </div>
        <div className="times">
          <span>{fmt(time)}</span>
          <span>{fmt(t.duration)}</span>
        </div>
      </div>
      <Lyrics
        track={dominant?.track ?? t}
        time={dominant?.position(now) ?? time}
      />
    </>
  );
}

const modeIcons = {
  precise: Crosshair,
  natural: Leaf,
  party: PartyPopper,
  creative: Shuffle,
};
function initialMode(): Mode {
  try {
    const saved = localStorage.getItem("dj.mode");
    if (saved && Object.hasOwn(modes, saved)) return saved as Mode;
  } catch {}
  return "natural";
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
    [order, setOrder] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false),
    [busy, setBusy] = useState(false);
  const [time, setTime] = useState(0);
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
  const current = tracks.find((t) => t.id === order[0]);
  const next = tracks.find((t) => t.id === order[1]),
    locked = mixing || busy;
  const [mode, setMode] = useState(initialMode);
  const [recent, setRecent] = useState(sessionMixes);
  const [seed, setSeed] = useState(newSeed);
  const following = tracks.find((t) => t.id === order[2]);
  useEffect(() => {
    try {
      localStorage.setItem("dj.mode", mode);
    } catch {}
  }, [mode]);
  useEffect(() => {
    try {
      sessionStorage.setItem("dj.mixes", JSON.stringify(recent));
    } catch {}
  }, [recent]);
  const plan = useMemo(
    () =>
      current && next
        ? planTransition(current, next, choice, {
            mode,
            recent,
            seed,
            following,
          })
        : undefined,
    [current, next, choice, mode, recent, seed, following],
  );
  const style = plan?.style ?? "smooth",
    bars = plan?.bars ?? 8;
  useEffect(() => {
    setChoice(undefined);
  }, [current?.id, next?.id]);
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
          setOrder(valid.slice(0, 5).map((t) => t.id));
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
      setOrder((prev) =>
        prev.length < 5 && !prev.includes(t.id) ? [...prev, t.id] : prev,
      );
      return;
    }
    if (change.action === "edit") {
      const { id, title, artist, folder } = change;
      setTracks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, title, artist, folder } : t)),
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
    m.master.gain.value = volume;
    return m;
  }
  async function run(action: (m: Mixer) => Promise<void>) {
    setBusy(true);
    try {
      await action(connect());
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Error de reproducció");
    } finally {
      setBusy(false);
    }
  }
  function start(t: Track, offset = 0, autoplay = true, change?: () => void) {
    void run(async (m) => {
      if (autoplay) await m.ctx.resume();
      else await m.ctx.suspend();
      const buffer = await m.load(t);
      m.play(t, buffer, offset);
      setGeneration((n) => n + 1);
      change?.();
      setPlaying(autoplay);
      setTime(offset);
    });
  }
  function advance() {
    setHistory((h) => [order[0], ...h]);
    setOrder((q) => q.slice(1));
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
    m.onStart = () => setMixing(true);
    m.onFinish = () => {
      if (next) skip();
      else {
        m.active = undefined;
        setPlaying(false);
        setTime(0);
      }
    };
    m.onChange = (from, to, played) => {
      setRecent((prev) => remember(prev, from, to, played));
      setSeed(newSeed());
      advance();
      setMixing(false);
      setTime(m.active!.position(m.ctx.currentTime));
    };
  }
  function toggle() {
    if (!mixer.current?.active) return start(current!, time);
    void run(async (m) => {
      if (playing) await m.ctx.suspend();
      else await m.ctx.resume();
      setPlaying(!playing);
    });
  }
  function mix() {
    if (!next || !current || !plan) return;
    void run(async (m) => {
      await m.ctx.resume();
      const [a, b] = await Promise.all([m.load(current), m.load(next)]);
      if (!m.active) m.play(current, a, time);
      setPlaying(true);
      if (
        m.active?.track.id === current.id &&
        m.mix(next, b, plan) !== undefined
      )
        setMixing(true);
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
    return <Cover index={tracks.indexOf(t)} />;
  }
  function metadata(t: Track) {
    return (
      <span className="meta">
        <b>{Math.round(t.bpm)} BPM</b>
        <b>{t.key}</b>
      </span>
    );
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
          order={order}
          cloud={cloud}
          loading={loading}
          online={online}
          playing={playing}
          locked={locked}
          toggle={toggle}
          notify={setNotice}
          onChange={changeCatalog}
          refresh={() => setRefreshKey((n) => n + 1)}
          remove={(id) =>
            setOrder((prev) => prev.filter((item) => item !== id))
          }
          enqueue={(ids) => setOrder((prev) => [...new Set([...prev, ...ids])])}
          play={(t) =>
            start(t, 0, true, () => {
              if (current) setHistory((prev) => [current.id, ...prev]);
              setOrder((prev) => [
                t.id,
                ...prev.slice(1).filter((id) => id !== t.id),
              ]);
            })
          }
        />
      ) : current ? (
        <>
          <section className="player">
            {art(current)}
            <div className="info">
              <strong className="live">
                <AudioLines size={16} />{" "}
                {mixing
                  ? "EN TRANSICIÓ"
                  : playing
                    ? "SONANT ARA"
                    : "PISTA ACTUAL"}
              </strong>
              <h1>{current.title}</h1>
              <p>{current.artist}</p>
              {metadata(current)}
            </div>
            <Wave
              track={current}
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
          <div className="columns">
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
              <div className="mode-title">
                <h3>Creativitat</h3>
                {next && current.ai && next.ai && (
                  <span className="ai-count">
                    <AudioLines size={14} />
                    Veus · IA
                  </span>
                )}
              </div>
              <div className="modes" role="group" aria-label="Creativitat">
                {(Object.keys(modes) as Mode[]).map((id) => {
                  const Icon = modeIcons[id];
                  return (
                    <button
                      key={id}
                      disabled={locked}
                      aria-pressed={mode === id}
                      onClick={() => {
                        setMode(id);
                        setChoice(undefined);
                      }}
                    >
                      <Icon size={17} />
                      {modes[id][0]}
                    </button>
                  );
                })}
              </div>
              <p className="mode-description">{modes[mode][1]}</p>
              {next && plan ? (
                <div className="proposal">
                  <p>
                    <Sparkles size={16} /> <b>{next.title}</b>
                    {choice && (
                      <button
                        disabled={locked}
                        onClick={() => setChoice(undefined)}
                      >
                        Restableix
                      </button>
                    )}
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
                                ? "Ajust personalitzat per a aquesta pista."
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
              <h3>Estil</h3>
              <div className="styles">
                {styles.map(([key, label, Icon]) => (
                  <button
                    key={key}
                    disabled={locked || !next}
                    aria-pressed={style === key}
                    onClick={() => setChoice({ ...choice, style: key })}
                  >
                    <Icon />
                    {label}
                  </button>
                ))}
              </div>
              <h3>Durada</h3>
              <div className="duration">
                {["Curta", "Mitjana", "Llarga"].map((l, i) => (
                  <button
                    key={i}
                    disabled={locked || !next}
                    aria-pressed={bars === 4 * 2 ** i}
                    onClick={() => setChoice({ ...choice, bars: 4 * 2 ** i })}
                  >
                    {l}
                    <small>{4 * 2 ** i} compassos</small>
                  </button>
                ))}
              </div>
              <button className="cta" disabled={locked || !next} onClick={mix}>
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
            <QueuePanel
              tracks={tracks}
              order={order}
              locked={locked}
              setOrder={setOrder}
              notify={setNotice}
            />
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
