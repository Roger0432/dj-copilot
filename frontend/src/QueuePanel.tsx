import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  ListMusic,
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
  history: string[];
  order: string[];
  locked: boolean;
  setOrder: Dispatch<SetStateAction<string[]>>;
  notify: (msg: string) => void;
};

export const QueuePanel = memo(function QueuePanel({
  tracks,
  history,
  order,
  locked,
  setOrder,
  notify,
}: Props) {
  const [picker, setPicker] = useState(false);
  const queue = order
    .slice(1)
    .map((id) => tracks.find((t) => t.id === id))
    .filter((t): t is Track => !!t);
  const current = tracks.find((t) => t.id === order[0])!;
  const [query, setQuery] = useState("");
  const suggestions = useMemo(() => {
    const excluded = new Set(order);
    const available = tracks.filter((t) => !t.error && !excluded.has(t.id));
    if (query.trim())
      return available.filter((t) => matches(t, query)).slice(0, 6);
    const fresh = available.filter((t) => !history.slice(0, 5).includes(t.id));
    return smartOrder(
      queue.at(-1) ?? current,
      fresh.length ? fresh : available,
      3,
    );
  }, [tracks, order, history, query]);
  function append(items: Track[]) {
    setOrder((prev) => [...new Set([...prev, ...items.map((t) => t.id)])]);
  }
  function remove(t: Track) {
    setOrder((prev) => prev.filter((id) => id !== t.id));
    if (!picker) notify("S’ha tret de la cua · " + t.title);
  }
  return (
    <section className="queue">
      <div className="row">
        <h2>
          <ListMusic />
          Cua <span>{queue.length}</span>
        </h2>
        <button
          className="sort"
          disabled={locked || queue.length < 2}
          aria-label="Ordenar cua intel·ligentment"
          onClick={() => {
            setOrder([
              current.id,
              ...smartOrder(current, queue).map((t) => t.id),
            ]);
            notify("Cua ordenada per ritme i tonalitat");
          }}
        >
          <Sparkles size={16} /> Ordre intel·ligent
        </button>
      </div>
      <div className="find-song">
        <Search size={17} />
        <input
          type="search"
          aria-label="Cerca ràpida"
          placeholder="Cançó o artista"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && suggestions[0]) append([suggestions[0]]);
            if (e.key === "Escape") setQuery("");
          }}
        />
        <button aria-label="Afegeix pistes" onClick={() => setPicker(true)}>
          <Folder size={17} /> Carpetes
        </button>
      </div>
      {(!!suggestions.length || query) && (
        <div className="quick">
          {!query && (
            <div className="row">
              <strong>
                <Sparkles size={14} />{" "}
                {queue.length
                  ? "Per continuar"
                  : "Cua buida · Propostes del DJ"}
              </strong>
              {suggestions.length > 1 && (
                <button onClick={() => append(suggestions)}>+ Totes</button>
              )}
            </div>
          )}
          {suggestions.map((t) => (
            <button
              key={t.id}
              className="suggest"
              aria-label={"Afegeix " + t.title}
              onClick={() => append([t])}
            >
              <Cover track={t} />
              <span className="name">
                <b>{t.title}</b>
                <small>{t.artist}</small>
              </span>
              <Plus size={18} />
            </button>
          ))}
          {!suggestions.length && (
            <small>Cap coincidència fora de la cua</small>
          )}
        </div>
      )}
      <div className="queued">
        {queue.map((t, i) => (
          <Swipe key={t.id} remove={locked ? undefined : () => remove(t)}>
            <div className="track">
              <Cover track={t} />
              <div className="name">
                <b>{t.title}</b>
                <small>{t.artist}</small>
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
                  setOrder(ids);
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
        {!queue.length
          ? "Toca una proposta o cerca una cançó per continuar."
          : "Llisca cap a l’esquerra per treure una pista de la cua."}
      </small>
      {picker && (
        <Picker
          tracks={tracks}
          order={order}
          locked={locked}
          remove={remove}
          close={() => setPicker(false)}
          add={(ids) => setOrder((prev) => [...new Set([...prev, ...ids])])}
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
