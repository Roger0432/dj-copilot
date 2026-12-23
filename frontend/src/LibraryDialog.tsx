import { useEffect, useRef, useState } from "react";
import {
  Folder,
  FolderInput,
  FolderPlus,
  Pencil,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Track } from "./audio";
import { Uploader, saveVoice } from "./Cloud";
import {
  counts,
  folderName,
  matches,
  saveChanges,
  songCount,
  type Change,
  type Mutation,
} from "./catalog";

export type Panel =
  | { type: "upload" | "analyze" }
  | { type: "create"; items: Track[]; suggest: string }
  | {
      type: "edit" | "options" | "move" | "delete" | "rename" | "organize";
      items: Track[];
    };

const titles = {
  upload: "Puja música",
  analyze: "Analitza les pistes pendents",
  create: "Nova carpeta",
  edit: "Edita la cançó",
  options: "Opcions",
  move: "Mou a una carpeta",
  delete: "Elimina de la biblioteca",
  rename: "Reanomena la carpeta",
  organize: "Organitza per artista",
};
const NEW = "/";
type Props = {
  panel: Panel;
  cloud: boolean;
  tracks: Track[];
  currentId?: string;
  folders: string[];
  activeFolder: string | null;
  locked: boolean;
  onChange: (c: Change) => void;
  refresh: () => void;
  open: (panel: Panel) => void;
  close: () => void;
  saved: (message: string, folder?: string | null) => void;
};

export function LibraryDialog({
  panel,
  cloud,
  tracks,
  currentId,
  folders,
  activeFolder,
  locked,
  onChange,
  refresh,
  open,
  close,
  saved,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const type = panel.type;
  const items = "items" in panel ? panel.items : [];
  const first = items[0];
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [progress, setProgress] = useState("");
  const [title, setTitle] = useState(first?.title ?? ""),
    [artist, setArtist] = useState(first?.artist ?? "");
  const [folder, setFolder] = useState(
    type === "edit"
      ? first.folder || ""
      : type === "move"
        ? !folders.length
          ? NEW
          : ""
        : NEW,
  );
  const [name, setName] = useState(
    panel.type === "create"
      ? folderName(panel.suggest)
      : type === "rename"
        ? first.folder || ""
        : "",
  );
  const [selected, setSelected] = useState(items.map((t) => t.id)),
    [query, setQuery] = useState("");
  const [destination, setDestination] = useState(activeFolder ?? NEW);
  const choices = tracks.filter((t) => matches(t, query));
  const invalid =
    folder === NEW && (!name.trim() || name.trim() !== folderName(name));
  const groups =
    type === "organize" ? counts(items.map((t) => folderName(t.artist))) : [];
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);
  const pending = tracks.filter((t) => !t.ai && !t.error);
  async function analyzePending() {
    setBusy(true);
    setError("");
    let done = 0;
    try {
      for (const track of pending) {
        setProgress(done + 1 + " / " + pending.length + " · " + track.title);
        const audio = await fetch("/api/audio/" + encodeURIComponent(track.id));
        if (!audio.ok) throw Error();
        await saveVoice(track, await audio.blob());
        done++;
      }
      saved("S’ha completat l’anàlisi de veu");
    } catch {
      setError(
        "S’ha interromput l’anàlisi. Pots reprendre-la en aquest ordinador.",
      );
    } finally {
      refresh();
      setProgress("");
      setBusy(false);
    }
  }
  async function submit() {
    if (busy || !selected.length) return;
    const destination = folder === NEW ? name.trim() : folder;
    let changes: Mutation[];
    let message: string;
    let goTo: string | null | undefined;
    if (type === "delete") {
      if (locked) return;
      changes = [{ action: "delete", ids: selected }];
      message =
        selected.length === 1
          ? "S’ha eliminat la cançó"
          : "S’han eliminat " + songCount(selected.length);
      if (
        activeFolder &&
        !tracks.some(
          (t) => t.folder === activeFolder && !selected.includes(t.id),
        )
      )
        goTo = null;
    } else if (type === "organize") {
      changes = groups.map(([group]) => ({
        action: "move",
        folder: group,
        ids: items
          .filter((t) => folderName(t.artist) === group)
          .map((t) => t.id),
      }));
      message = "S’han organitzat " + songCount(items.length) + " per artista";
      goTo = null;
    } else {
      if (invalid) {
        setError("Escriu un nom de carpeta sense barres.");
        return;
      }
      if (
        (type === "rename" || type === "create") &&
        folders.includes(destination)
      ) {
        setError("Aquesta carpeta ja existeix. Tria un altre nom.");
        return;
      }
      if (type === "edit") {
        if (!title.trim() || !artist.trim()) {
          setError("Cal indicar el títol i l’artista.");
          return;
        }
        changes = [
          {
            action: "edit",
            id: first.id,
            title: title.trim(),
            artist: artist.trim(),
            folder: destination,
          },
        ];
        message = "Canvis desats";
        if (activeFolder !== null && destination !== activeFolder)
          goTo = destination;
      } else {
        changes = [{ action: "move", ids: selected, folder: destination }];
        message =
          type === "rename"
            ? "Carpeta reanomenada"
            : type === "create"
              ? "Carpeta creada"
              : "S’ha canviat la carpeta de " + songCount(selected.length);
        goTo = destination;
      }
    }
    setError("");
    setBusy(true);
    try {
      await saveChanges(changes, onChange, setProgress);
      saved(message, goTo);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "No s’han pogut desar els canvis.",
      );
      refresh();
    } finally {
      setBusy(false);
    }
  }
  const Icon =
    type === "delete"
      ? Trash2
      : type === "upload"
        ? Upload
        : type === "organize" || type === "analyze"
          ? Sparkles
          : type === "create"
            ? FolderPlus
            : type === "move"
              ? FolderInput
              : Pencil;
  return (
    <dialog
      className="manager"
      ref={ref}
      aria-labelledby="modal-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="row">
        <h2 id="modal-heading" className={type === "delete" ? "danger" : ""}>
          <Icon />
          {titles[type]}
        </h2>
        <button aria-label="Tanca" disabled={busy} onClick={close}>
          <X size={20} />
        </button>
      </div>
      {type === "analyze" ? (
        <>
          <p>
            Es descarregarà l’àudio de {songCount(pending.length)} per detectar
            la veu en aquest dispositiu. Fes-ho des de l’ordinador i mantén la
            pestanya oberta fins que acabi.
          </p>
          <p aria-live="polite">{progress}</p>
          {error && <p role="alert">{error}</p>}
          <button
            className="cta"
            disabled={busy || !pending.length}
            onClick={analyzePending}
          >
            <Sparkles size={16} />
            Analitza amb IA
          </button>
        </>
      ) : type === "upload" ? (
        <>
          <label>
            Carpeta de destinació
            <select
              disabled={busy}
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
            >
              <option value={NEW}>Conserva les carpetes d’origen</option>
              <option value="">Sense carpeta</option>
              {folders.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <Uploader
            cloud={cloud}
            destination={destination === NEW ? null : destination}
            onBusy={setBusy}
            added={(track) => onChange({ action: "add", track })}
          />
          <button className="library finish" disabled={busy} onClick={close}>
            Fet
          </button>
        </>
      ) : type === "options" ? (
        <div className="options">
          <strong>{first.title}</strong>
          <small>
            {first.artist} · {first.folder || "Sense carpeta"}
          </small>
          <button onClick={() => open({ type: "edit", items })}>
            <Pencil size={17} />
            Edita la cançó
          </button>
          <button onClick={() => open({ type: "move", items })}>
            <FolderInput size={17} />
            Mou a una carpeta
          </button>
          <button
            className="danger"
            disabled={locked}
            onClick={() => open({ type: "delete", items })}
          >
            <Trash2 size={17} />
            Elimina de la biblioteca
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <fieldset disabled={busy}>
            {type === "delete" ? (
              <>
                <p>
                  {cloud
                    ? "S’esborraran definitivament del servidor l’àudio i les dades de les pistes indicades. Aquesta acció no es pot desfer."
                    : "Els fitxers es mouran a la paperera local de data/trash/."}
                </p>
                <div className="review">
                  {items.map((t) => (
                    <div key={t.id}>
                      <b>{t.title}</b>
                      <small>{t.artist}</small>
                    </div>
                  ))}
                </div>
                {items.some((t) => t.id === currentId) && (
                  <p>
                    La selecció inclou la pista actual. La reproducció
                    s’aturarà.
                  </p>
                )}
              </>
            ) : type === "organize" ? (
              <>
                <p>
                  Es mouran {songCount(items.length)} sense carpeta. Les que ja
                  has classificat es quedaran on són.
                </p>
                <div className="review">
                  {groups.map(([group, n]) => (
                    <div className="row" key={group}>
                      <Folder size={17} />
                      <b>{group}</b>
                      <small>{songCount(n)}</small>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                {type === "edit" && (
                  <>
                    <label>
                      Títol
                      <input
                        required
                        maxLength={512}
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                    </label>
                    <label>
                      Artista
                      <input
                        required
                        maxLength={512}
                        value={artist}
                        onChange={(e) => setArtist(e.target.value)}
                      />
                    </label>
                  </>
                )}
                {type === "move" && (
                  <p>
                    {items.length === 1
                      ? first.title + " · " + first.artist
                      : songCount(items.length) + " seleccionades"}
                  </p>
                )}
                {(type === "move" || type === "edit") && (
                  <label>
                    Carpeta
                    <select
                      value={folder}
                      onChange={(e) => setFolder(e.target.value)}
                    >
                      <option value="">Sense carpeta</option>
                      {folders.map((f) => (
                        <option key={f}>{f}</option>
                      ))}
                      <option value={NEW}>＋ Nova carpeta</option>
                    </select>
                  </label>
                )}
                {folder === NEW && (
                  <label>
                    Nom de la carpeta
                    <input
                      required
                      maxLength={80}
                      placeholder="P. ex. Viatge d’estiu"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                )}
                {type === "create" && (
                  <>
                    <label>
                      Tria almenys una cançó · {selected.length}
                      <input
                        type="search"
                        placeholder="Cerca per títol o artista"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <div className="review pick">
                      {choices.map((t) => (
                        <label key={t.id}>
                          <input
                            type="checkbox"
                            checked={selected.includes(t.id)}
                            onChange={(e) =>
                              setSelected(
                                e.target.checked
                                  ? [...selected, t.id]
                                  : selected.filter((id) => id !== t.id),
                              )
                            }
                          />
                          <span>
                            {t.title}
                            <small>{t.artist}</small>
                          </span>
                        </label>
                      ))}
                      {!choices.length && <p>No hi ha cançons per mostrar.</p>}
                    </div>
                  </>
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="form-buttons">
              <button type="button" className="library" onClick={close}>
                Cancel·la
              </button>
              <button
                className={"cta" + (type === "delete" ? " destructive" : "")}
                disabled={!selected.length || (type === "delete" && locked)}
              >
                {busy
                  ? progress
                  : type === "delete"
                    ? "Elimina " + songCount(items.length)
                    : type === "create"
                      ? "Crea la carpeta"
                      : type === "move"
                        ? "Mou"
                        : type === "organize"
                          ? "Organitza"
                          : "Desa els canvis"}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </dialog>
  );
}
