import { Cover, Portrait, album } from "./Cover";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  AudioLines,
  Check,
  ChevronDown,
  Ellipsis,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  ListPlus,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { Swipe } from "./Swipe";
import type { Track } from "./audio";
import { compare, counts, matches, songCount, type Change } from "./catalog";
import { LibraryDialog, type Panel } from "./LibraryDialog";

type Props = {
  tracks: Track[];
  order: string[];
  cloud: boolean;
  loading: boolean;
  online: boolean;
  playing: boolean;
  locked: boolean;
  toggle: () => void;
  play: (t: Track) => void;
  remove: (id: string) => void;
  enqueue: (ids: string[]) => void;
  notify: (message: string) => void;
  onChange: (c: Change) => void;
  refresh: () => void;
};
type Filter =
  { kind: "all" } | { kind: "artist" | "folder" | "genre"; name: string };
const all: Filter = { kind: "all" };
const formatDuration = (s: number) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const sorts = {
  title: (a: Track, b: Track) => compare(a.title, b.title),
  artist: (a: Track, b: Track) => compare(a.artist, b.artist),
  folder: (a: Track, b: Track) => compare(a.folder ?? "", b.folder ?? ""),
  bpm: (a: Track, b: Track) => (a.bpm || 0) - (b.bpm || 0),
  duration: (a: Track, b: Track) => (a.duration || 0) - (b.duration || 0),
};

export function LibraryPage({
  tracks: originals,
  order,
  cloud,
  loading,
  online,
  playing,
  locked,
  toggle,
  play,
  enqueue,
  remove,
  notify,
  onChange,
  refresh,
}: Props) {
  const [genres, setGenres] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    // Resolve shared artist catalogues first. Missing individual titles
    // must not hold up the rest of the library.
    for (const t of originals) {
      if (t.genre || t.demo) continue;
      void album(t).then(({ genre }) => {
        if (live && genre)
          setGenres((prev) => ({
            ...prev,
            [t.id + t.title + t.artist]: genre,
          }));
      });
    }
    return () => {
      live = false;
    };
  }, [originals]);
  const tracks = useMemo(() => {
    const known = (t: Track) =>
      t.genre ||
      genres[t.id + t.title + t.artist] ||
      (t.demo ? "Electrònica" : "");
    const reference = new Map<string, Track[]>();
    for (const t of originals) {
      if (!known(t)) continue;
      if (!reference.has(t.artist)) reference.set(t.artist, []);
      reference.get(t.artist)!.push(t);
    }
    return originals.map((t) => {
      const exact = known(t);
      if (exact) return { ...t, genre: exact };
      const near = [...(reference.get(t.artist) ?? [])]
        .sort((a, b) => Math.abs(a.bpm - t.bpm) - Math.abs(b.bpm - t.bpm))
        .slice(0, 5);
      const votes = counts(near.map(known)).sort((a, b) => b[1] - a[1]);
      return {
        ...t,
        genre: votes[0]?.[0] ?? "Sense estil",
        estimated: !!near.length,
      };
    });
  }, [originals, genres]);
  const styles = useMemo(() => counts(tracks.map((t) => t.genre)), [tracks]);
  const [filter, setFilter] = useState<Filter>(all);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<keyof typeof sorts>("title");
  const [selected, setSelected] = useState<string[]>([]);
  const [panel, setPanel] = useState<Panel | null>(null);
  const selectAll = useRef<HTMLInputElement>(null);
  const artists = useMemo(() => counts(tracks.map((t) => t.artist)), [tracks]);
  const folders = useMemo(
    () => counts(tracks.map((t) => t.folder || "").filter(Boolean)),
    [tracks],
  );
  const unsorted = tracks.filter((t) => !t.folder);
  const mins = Math.floor(
    tracks.reduce((acc, t) => acc + (t.duration || 0), 0) / 60,
  );
  const visible = useMemo(
    () =>
      tracks
        .filter(
          (t) =>
            (filter.kind === "all" || (t[filter.kind] || "") === filter.name) &&
            (!query || matches(t, query)),
        )
        .sort((a, b) => sorts[sort](a, b) || sorts.title(a, b)),
    [filter, query, sort, tracks],
  );
  const picked = visible.filter((t) => selected.includes(t.id));
  const activeFolder = filter.kind === "folder" ? filter.name : null;
  const folderItems = activeFolder
    ? tracks
        .filter((t) => t.folder === activeFolder)
        .sort((a, b) => sorts[sort](a, b) || sorts.title(a, b))
    : [];
  const selection = picked.length > 0;
  useEffect(() => {
    // A rename or deletion can remove the last song matching the current filter.
    if (filter.kind === "all" || !filter.name || loading) return;
    if (!tracks.some((t) => t[filter.kind] === filter.name)) setFilter(all);
  }, [filter, tracks, loading]);
  useEffect(() => {
    if (selectAll.current)
      selectAll.current.indeterminate =
        selection && picked.length < visible.length;
  }, [picked.length, visible.length, selection]);
  function choose(f: Filter) {
    setFilter(f);
    setQuery("");
    setSelected([]);
  }
  function add(items: Track[]) {
    const ids = items
      .filter((t) => !t.error && !order.includes(t.id))
      .map((t) => t.id);
    if (ids.length) {
      enqueue(ids);
      notify(
        ids.length === 1
          ? "S’ha afegit una cançó a la cua"
          : ids.length + " cançons afegides a la cua",
      );
    } else notify("Les pistes ja són a la cua o no es poden reproduir.");
    setSelected([]);
  }
  function takeOut(t: Track) {
    remove(t.id);
    notify("S’ha tret de la cua · " + t.title);
  }
  function showNew() {
    setPanel({
      type: "create",
      items: selection ? picked : [],
      suggest: filter.kind === "artist" ? filter.name : "",
    });
  }
  function nav(f: Filter, label: string, n: number) {
    const active =
      f.kind === filter.kind &&
      (f.kind === "all" || (filter.kind !== "all" && f.name === filter.name));
    const Icon =
      f.kind === "all"
        ? Music2
        : f.kind === "artist"
          ? UserRound
          : active
            ? FolderOpen
            : Folder;
    return (
      <button
        key={f.kind + label}
        aria-pressed={active}
        onClick={() => choose(f)}
      >
        {f.kind === "artist" ? (
          <Portrait
            name={label}
            demo={tracks.find((t) => t.artist === label)?.demo ?? false}
          />
        ) : (
          <Icon size={17} />
        )}
        <span>{label}</span>
        <small>{n}</small>
      </button>
    );
  }
  const listName =
    filter.kind === "all"
      ? "Totes les cançons"
      : filter.name || "Sense carpeta";
  const newFolder = (
    <button
      title="Nova carpeta"
      aria-label="Nova carpeta"
      className="make-folder"
      onClick={showNew}
    >
      <FolderPlus size={19} />
    </button>
  );
  return (
    <div className="catalog">
      <div className="catalog-title">
        <div>
          <h1>Biblioteca</h1>
          <p>
            {loading
              ? "Carregant…"
              : songCount(tracks.length) +
                " · " +
                artists.length +
                (artists.length === 1 ? " artista" : " artistes") +
                " · " +
                (mins >= 60 ? Math.floor(mins / 60) + " h " : "") +
                (mins % 60) +
                " min"}
          </p>
          {!loading && tracks.length > 0 && (
            <small className="ai-count">
              <Sparkles size={13} /> Veu analitzada amb IA ·{" "}
              {tracks.filter((t) => t.ai).length}/{tracks.length}
              {cloud && (
                <span>
                  · Amb lletra {tracks.filter((t) => t.hasLyrics).length}/
                  {tracks.length}
                </span>
              )}
              {tracks.some((t) => !t.ai && !t.error) && (
                <button
                  disabled={!online}
                  onClick={() => setPanel({ type: "analyze" })}
                >
                  Analitza les pendents
                </button>
              )}
            </small>
          )}
        </div>
        <button
          className="cta"
          disabled={loading || !online}
          onClick={() => setPanel({ type: "upload" })}
        >
          <Upload size={18} /> Puja música
        </button>
      </div>
      {!online && !loading && (
        <p role="alert">
          No s’ha pogut connectar amb la biblioteca.{" "}
          <button onClick={refresh}>Torna-ho a provar</button>
        </p>
      )}
      <div className="catalog-layout">
        <aside>
          <div className="side-label">Les meves carpetes{newFolder}</div>
          {nav(all, "Totes les cançons", tracks.length)}
          {nav({ kind: "folder", name: "" }, "Sense carpeta", unsorted.length)}
          {folders.map(([name, n]) => nav({ kind: "folder", name }, name, n))}
          <div className="side-label">Estils</div>
          {styles.map(([name, n]) => nav({ kind: "genre", name }, name, n))}
          {!!artists.length && <div className="side-label">Artistes</div>}
          {artists.map(([name, n]) => nav({ kind: "artist", name }, name, n))}
        </aside>
        <div className="songs">
          <div className="search-tools">
            <label className="query">
              <Search size={19} />
              <input
                aria-label="Cerca"
                placeholder="Cerca per títol o artista"
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelected([]);
                }}
              />
            </label>
            <label className="sort-choice">
              <ArrowUpDown size={16} />
              <select
                aria-label="Ordena per"
                value={sort}
                onChange={(e) => setSort(e.target.value as keyof typeof sorts)}
              >
                <option value="title">Títol</option>
                <option value="artist">Artista</option>
                <option value="folder">Carpeta</option>
                <option value="bpm">BPM</option>
                <option value="duration">Durada</option>
              </select>
              <ChevronDown size={15} />
            </label>
          </div>
          <div className="mobile-tools">
            <label className="filter-choice">
              <FolderOpen size={17} />
              <select
                aria-label="Filtra per carpeta, estil o artista"
                value={
                  filter.kind === "all"
                    ? "all"
                    : filter.kind + ":" + filter.name
                }
                onChange={(e) => {
                  const key = e.target.value;
                  choose(
                    key === "all"
                      ? all
                      : {
                          kind: key.startsWith("folder:")
                            ? "folder"
                            : key.startsWith("genre:")
                              ? "genre"
                              : "artist",
                          name: key.slice(key.indexOf(":") + 1),
                        },
                  );
                }}
              >
                <option value="all">Totes les cançons</option>
                <optgroup label="Carpetes">
                  <option value="folder:">Sense carpeta</option>
                  {folders.map(([name]) => (
                    <option key={name} value={"folder:" + name}>
                      {name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Estils">
                  {styles.map(([name]) => (
                    <option key={name} value={"genre:" + name}>
                      {name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Artistes">
                  {artists.map(([name]) => (
                    <option key={name} value={"artist:" + name}>
                      {name}
                    </option>
                  ))}
                </optgroup>
              </select>
              <ChevronDown size={15} />
            </label>
            {newFolder}
          </div>
          <div className="artist-strip">
            {artists.map(([name, n]) => nav({ kind: "artist", name }, name, n))}
          </div>
          {activeFolder && (
            <div className="folder-actions">
              <button onClick={() => setPanel({ type: "addTo", items: [] })}>
                <Plus size={16} /> Afegeix cançons
              </button>
              <button
                onClick={() => setPanel({ type: "clear", items: folderItems })}
              >
                <Trash2 size={16} /> Elimina carpeta
              </button>
            </div>
          )}
          <div className="record-list">
            <div
              className={
                "selection-tools" + (selection ? " has-selection" : "")
              }
            >
              <input
                type="checkbox"
                ref={selectAll}
                aria-label="Selecciona totes les visibles"
                checked={selection && picked.length === visible.length}
                disabled={!visible.length}
                onChange={(e) =>
                  setSelected(e.target.checked ? visible.map((t) => t.id) : [])
                }
              />
              {selection ? (
                <>
                  <b>
                    {picked.length}{" "}
                    <span>
                      {picked.length === 1 ? "seleccionada" : "seleccionades"}
                    </span>
                  </b>
                  <button
                    aria-label="Afegeix la selecció a la cua"
                    disabled={locked}
                    onClick={() => add(picked)}
                  >
                    <ListPlus size={18} />
                    <span>A la cua</span>
                  </button>
                  <button
                    onClick={() => setPanel({ type: "move", items: picked })}
                  >
                    <FolderInput size={17} />
                    Mou
                  </button>
                  <button
                    className="remove"
                    disabled={locked}
                    onClick={() => setPanel({ type: "delete", items: picked })}
                  >
                    <Trash2 size={17} />
                    Elimina
                  </button>
                  <button aria-label="Desmarca" onClick={() => setSelected([])}>
                    <X size={18} />
                  </button>
                </>
              ) : (
                <>
                  {activeFolder ? (
                    <Swipe add={!locked ? () => add(folderItems) : undefined}>
                      <b className="folder-label">{listName}</b>
                    </Swipe>
                  ) : (
                    <b>{listName}</b>
                  )}
                  <small>{visible.length}</small>
                  {activeFolder && (
                    <button
                      aria-label="Reanomena la carpeta"
                      title="Reanomena la carpeta"
                      onClick={() =>
                        setPanel({
                          type: "rename",
                          items: folderItems,
                        })
                      }
                    >
                      <Pencil size={15} />
                    </button>
                  )}
                  <span className="filler" />
                  {!!visible.length && (
                    <button
                      className={
                        "add-all" + (activeFolder ? " folder-add" : "")
                      }
                      disabled={locked}
                      onClick={() => add(activeFolder ? folderItems : visible)}
                    >
                      <ListPlus size={18} />
                      {activeFolder
                        ? "Afegeix carpeta"
                        : "Afegeix-les totes a la cua"}
                    </button>
                  )}
                </>
              )}
            </div>
            {!visible.length && (
              <div className="no-records">
                <Music2 />
                <h3>
                  {loading
                    ? "Carregant cançons…"
                    : !tracks.length
                      ? "Encara no hi ha cançons"
                      : "No hi ha resultats"}
                </h3>
                {tracks.length > 0 ? (
                  <button onClick={() => choose(all)}>
                    Mostra totes les cançons
                  </button>
                ) : null}
              </div>
            )}
            {visible.map((t) => {
              const checked = selected.includes(t.id);
              const current = t.id === order[0];
              const inQueue = order.includes(t.id);
              const sound = current && playing;

              return (
                <Swipe
                  key={t.id}
                  add={
                    !locked && !inQueue && !t.error ? () => add([t]) : undefined
                  }
                  remove={
                    inQueue && !current && !locked
                      ? () => takeOut(t)
                      : undefined
                  }
                >
                  <div className={"record" + (checked ? " selected" : "")}>
                    <input
                      aria-label={"Selecciona " + t.title}
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelected((prev) =>
                          checked
                            ? prev.filter((id) => id !== t.id)
                            : [...prev, t.id],
                        )
                      }
                    />
                    <button
                      aria-label={(sound ? "Pausa " : "Reprodueix ") + t.title}
                      className={"album" + (sound ? " sounding" : "")}
                      disabled={locked || !!t.error}
                      onClick={() => (current ? toggle() : play(t))}
                    >
                      <Cover track={t} />
                      {sound ? (
                        <Pause size={15} fill="currentColor" />
                      ) : (
                        <Play size={15} fill="currentColor" />
                      )}
                    </button>
                    <button
                      className="record-info"
                      onClick={() => setPanel({ type: "edit", items: [t] })}
                      title={t.title + " · " + t.artist}
                    >
                      <b>
                        {sound && <AudioLines size={14} />}
                        {t.title}
                      </b>
                      <small>
                        {t.artist} · {t.estimated ? "≈ " : ""}
                        {t.genre}
                        {t.estimated ? " (estimat)" : ""}
                        {t.folder && t.folder !== t.artist && (
                          <span className="compact-folder"> · {t.folder}</span>
                        )}
                      </small>
                    </button>
                    <span className="record-folder" title={t.folder}>
                      {t.folder && (
                        <>
                          <Folder size={14} />
                          <span>{t.folder}</span>
                        </>
                      )}
                    </span>
                    {t.error ? (
                      <small className="bad-record">Error d’anàlisi</small>
                    ) : (
                      <>
                        <span className="record-bpm">
                          {Math.round(t.bpm)} <small>BPM</small>
                        </span>
                        <b className="record-key">{t.key}</b>
                        <span className="record-time">
                          {formatDuration(t.duration)}
                        </span>
                      </>
                    )}
                    <div className="record-actions">
                      <button
                        aria-label={
                          inQueue
                            ? current
                              ? "Pista actual"
                              : "Treu de la cua " + t.title
                            : "Afegeix " + t.title
                        }
                        title={
                          inQueue
                            ? current
                              ? "Pista actual"
                              : "Treu de la cua"
                            : "Afegeix a la cua"
                        }
                        disabled={locked || current || !!t.error}
                        onClick={() => (inQueue ? takeOut(t) : add([t]))}
                      >
                        {current ? (
                          <Check size={18} />
                        ) : inQueue ? (
                          <X size={17} />
                        ) : (
                          <Plus size={18} />
                        )}
                      </button>
                      <button
                        aria-label={"Edita " + t.title}
                        title="Edita"
                        onClick={() => setPanel({ type: "edit", items: [t] })}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        className="remove"
                        aria-label={"Elimina " + t.title}
                        title="Elimina de la biblioteca"
                        disabled={locked}
                        onClick={() => setPanel({ type: "delete", items: [t] })}
                      >
                        <Trash2 size={16} />
                      </button>
                      <button
                        aria-label={"Opcions de " + t.title}
                        onClick={() =>
                          setPanel({ type: "options", items: [t] })
                        }
                      >
                        <Ellipsis size={21} />
                      </button>
                    </div>
                  </div>
                </Swipe>
              );
            })}
          </div>
        </div>
      </div>
      {panel && (
        <LibraryDialog
          key={panel.type}
          panel={panel}
          cloud={cloud}
          tracks={tracks}
          currentId={order[0]}
          folders={folders.map(([n]) => n)}
          activeFolder={activeFolder}
          locked={locked}
          onChange={onChange}
          refresh={refresh}
          open={setPanel}
          close={() => setPanel(null)}
          saved={(msg, folder) => {
            setPanel(null);
            setSelected([]);
            notify(msg);
            if (folder !== undefined)
              choose(folder === null ? all : { kind: "folder", name: folder });
          }}
        />
      )}
    </div>
  );
}
