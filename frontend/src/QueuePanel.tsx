import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ListMusic,
  Play,
  ListStart,
  Check,
  Sparkles,
  ChevronUp,
  X,
  Search,
  Plus,
  Folder,
  ListPlus,
  Minus,
} from "lucide-react";
import { smartOrder, type Track } from "./audio";
import { counts, matches, normalize, songCount, compare } from "./catalog";
import { Cover } from "./Cover";
import { Swipe } from "./Swipe";

type Props = {
  tracks: Track[];
  manual: number;
  play: (t: Track) => void;
  removeQueued: (id: string) => void;
  enqueue: (ids: string[], first?: boolean) => void;
  order: string[];
  locked: boolean;
  reorder: (ids: string[]) => void;
  notify: (msg: string) => void;
};

export const QueuePanel = memo(function QueuePanel({
  tracks,
  manual,
  play,
  removeQueued,
  enqueue,
  order,
  locked,
  reorder,
  notify,
}: Props) {
  const [picker, setPicker] = useState(false);
  const queue = order
    .slice(1)
    .map((id) => tracks.find((t) => t.id === id))
    .filter((t): t is Track => !!t);
  const current = tracks.find((t) => t.id === order[0])!;
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const [limit, more] = useState(40);
  useEffect(() => {
    function focus(e: KeyboardEvent) {
      if (e.key === "/" && !picker && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, [picker]);
  const catalog = useMemo(
    () =>
      tracks.filter((t) => !t.error).sort((a, b) => compare(a.title, b.title)),
    [tracks],
  );
  const results = useMemo(
    () => (query ? catalog.filter((t) => matches(t, query)) : catalog),
    [catalog, query],
  );
  const fixed = new Set(order.slice(0, manual));
  function pick(t: Track, first = false) {
    enqueue([t.id], first);
  }
  function remove(t: Track) {
    removeQueued(t.id);
    if (!picker) notify("S’ha tret de la cua · " + t.title);
  }
  return (
    <section id="songs" className="queue">
      <div className="find-song">
        <Search size={18} />
        <input
          ref={search}
          type="search"
          aria-label="Cerca ràpida"
          placeholder="Cerca música"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            more(40);
          }}
          onKeyDown={(e) => {
            const hit = results.find((t) => !fixed.has(t.id));
            if (e.key === "Enter" && hit) pick(hit, e.shiftKey);
            if (e.key === "Escape") setQuery("");
          }}
        />
        <button aria-label="Afegeix pistes" onClick={() => setPicker(true)}>
          <Folder size={17} /> Carpetes
        </button>
      </div>
      <div
        className="crate"
        key={query}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (
            el.scrollTop + el.clientHeight >= el.scrollHeight - 100 &&
            limit < results.length
          )
            more((n) => n + 40);
        }}
      >
        {results.slice(0, limit).map((t) => {
          const index = order.indexOf(t.id);
          const chosen = fixed.has(t.id);
          return (
            <div key={t.id} className="pick-row">
              <button
                disabled={locked || index === 0}
                className="launch"
                aria-label={"Reprodueix ara " + t.title}
                onClick={() => play(t)}
              >
                <Cover track={t} />
                <Play size={14} fill="currentColor" />
              </button>
              <button
                className="pick-name"
                disabled={index === 0 || chosen}
                aria-label={"Afegeix " + t.title}
                onClick={() => pick(t)}
              >
                <span className="name">
                  <b>{t.title}</b>
                  <small>
                    {t.artist} · {Math.round(t.bpm)} BPM
                  </small>
                </span>
                {chosen ? (
                  <span className="rank">
                    {index === 0 ? (
                      "Ara"
                    ) : (
                      <>
                        <Check size={14} />
                        {index}
                      </>
                    )}
                  </span>
                ) : (
                  <Plus size={19} />
                )}
              </button>
              <button
                title="Posa-la a continuació"
                aria-label={"Posa a continuació " + t.title}
                disabled={index === 0 || (index === 1 && chosen)}
                onClick={() => pick(t, true)}
              >
                <ListStart size={19} />
              </button>
            </div>
          );
        })}
        {!results.length && <p>No hi ha coincidències</p>}
      </div>
      <small className="hint">
        Toca el títol per afegir-lo o <ListStart size={15} /> per posar-lo
        primer.
      </small>

      <div id="up-next" className="row">
        <h2>
          <ListMusic />
          Cua <span>{queue.length}</span>
        </h2>
        <button
          className="sort"
          disabled={locked || queue.length < 2}
          aria-label="Ordenar cua intel·ligentment"
          onClick={() => {
            reorder([
              current.id,
              ...smartOrder(current, queue).map((t) => t.id),
            ]);
            notify("Cua ordenada per ritme i tonalitat");
          }}
        >
          <Sparkles size={16} /> Ordre intel·ligent
        </button>
      </div>
      <div className="queued">
        {queue.map((t, i) => (
          <Swipe key={t.id} remove={locked ? undefined : () => remove(t)}>
            <div className="track">
              <Cover track={t} />
              <div className="name">
                <b>{t.title}</b>
                <small>
                  {t.artist} {i + 1 >= manual && <em>DJ</em>}
                </small>
              </div>
              <span className="meta">
                <b>{Math.round(t.bpm)} BPM</b>
                <b>{t.key}</b>
              </span>
              <button
                aria-label={"Puja " + t.title}
                disabled={locked || !i}
                onClick={() => {
                  const ids = [...order];
                  [ids[i], ids[i + 1]] = [ids[i + 1], ids[i]];
                  reorder(ids);
                }}
              >
                <ChevronUp size={18} />
              </button>
              <button
                aria-label={"Treu de la cua " + t.title}
                title="Treu de la cua"
                disabled={locked}
                onClick={() => remove(t)}
              >
                <X size={17} />
              </button>
            </div>
          </Swipe>
        ))}
      </div>
      <small className="queue-help">
        <Sparkles size={14} /> El DJ completa la cua al ritme de l’última pista.
      </small>
      {picker && (
        <Picker
          tracks={tracks}
          order={order.slice(0, manual)}
          locked={locked}
          remove={remove}
          close={() => setPicker(false)}
          add={enqueue}
        />
      )}
    </section>
  );
});

type PickerProps = Pick<Props, "tracks" | "order" | "locked"> & {
  close: () => void;
  add: (ids: string[]) => void;
  remove: (t: Track) => void;
};
function Picker({ tracks, order, locked, close, add, remove }: PickerProps) {
  const [term, setTerm] = useState("");
  const [feedback, setFeedback] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    el.querySelector("input")?.focus();
    return () => el.close();
  }, []);
  const valid = tracks
    .filter((t) => !t.error)
    .sort((a, b) => compare(a.title, b.title));
  const songs = valid.filter((t) => matches(t, term));
  const folders = counts(
    valid
      .map((t) => t.folder || "")
      .filter((name) => name && normalize(name).includes(normalize(term))),
  );
  function append(items: Track[]) {
    const ids = items.filter((t) => !order.includes(t.id)).map((t) => t.id);
    if (ids.length) add(ids);
    setFeedback(
      ids.length === 1
        ? "S’ha afegit una cançó"
        : ids.length
          ? "S’han afegit " + songCount(ids.length)
          : "Ja és a la cua",
    );
  }
  return (
    <dialog
      ref={modal}
      className="picker"
      onCancel={close}
      aria-label="Afegeix pistes"
    >
      <div className="row">
        <h2>
          <ListPlus />
          Afegeix a la cua
        </h2>
        <button aria-label="Tanca" onClick={close}>
          <X size={20} />
        </button>
      </div>
      <label className="query">
        <Search size={18} />
        <input
          autoFocus
          type="search"
          placeholder="Cerca per títol, artista o carpeta"
          aria-label="Cerca per títol, artista o carpeta"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      </label>
      <p aria-live="polite">
        {locked
          ? "Espera que acabi la mescla."
          : feedback ||
            "Llisca cap a la dreta per afegir o cap a l’esquerra per treure."}
      </p>
      <div className="results">
        {!!folders.length && <h3>Carpetes</h3>}
        {folders.map(([folder, n]) => {
          const items = valid.filter((t) => t.folder === folder);
          const ready = items.some((t) => !order.includes(t.id));
          return (
            <Swipe key={folder} add={locked ? undefined : () => append(items)}>
              <button
                className="pick-folder"
                disabled={locked || !ready}
                onClick={() => append(items)}
              >
                <Folder size={19} />
                <span className="name">
                  <b>{folder}</b>
                  <small>{songCount(n)}</small>
                </span>
                {ready ? <ListPlus size={20} /> : <small>A la cua</small>}
              </button>
            </Swipe>
          );
        })}
        <h3>{songCount(songs.length)}</h3>
        {songs.map((t) => {
          const queued = order.includes(t.id),
            current = t.id === order[0];
          const takeOut = () => {
            remove(t);
            setFeedback("S’ha tret una cançó de la cua");
          };
          return (
            <Swipe
              key={t.id}
              add={!locked && !queued ? () => append([t]) : undefined}
              remove={queued && !current && !locked ? takeOut : undefined}
            >
              <div className="pick-item">
                <Cover track={t} />
                <div className="name">
                  <b>{t.title}</b>
                  <small>{t.artist}</small>
                </div>
                {current ? (
                  <small>Actual</small>
                ) : (
                  <button
                    aria-label={
                      (queued ? "Treu de la cua " : "Afegeix ") + t.title
                    }
                    disabled={locked}
                    className={queued ? "in-queue" : ""}
                    onClick={queued ? takeOut : () => append([t])}
                  >
                    {queued ? (
                      <>
                        <Minus size={16} /> A la cua
                      </>
                    ) : (
                      <Plus size={20} />
                    )}
                  </button>
                )}
              </div>
            </Swipe>
          );
        })}
        {!songs.length && !folders.length && <p>No s’han trobat resultats.</p>}
      </div>
      <button className="cta" onClick={close}>
        Fet · {order.length - 1} a la cua
      </button>
    </dialog>
  );
}
