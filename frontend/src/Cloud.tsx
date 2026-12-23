import { useRef, useState } from "react";
import { AudioLines, Upload, FolderOpen, LockKeyhole } from "lucide-react";
import { put } from "@vercel/blob/client";
import { folderName } from "./catalog";
import type { Track } from "./audio";

async function post(route: string, body: object) {
  const response = await fetch("/api/" + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.status === 401)
    throw Error("Accés denegat. Torna a iniciar sessió.");
  if (response.status === 422)
    throw Error("Cal àudio mono o estèreo de 12 segons a 15 minuts.");
  if (!response.ok)
    throw Error("Error del servidor (" + response.status + ").");
  return response;
}

export function Login() {
  const [error, setError] = useState(""),
    [working, setWorking] = useState(false);
  return (
    <main className="login">
      <section>
        <div className="logo">
          <AudioLines strokeWidth={3} /> DJ Copilot
        </div>
        <h1>Biblioteca privada</h1>
        <p>Entra per escoltar i pujar la teva música.</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setWorking(true);
            const password = new FormData(e.currentTarget).get("password");
            try {
              await post("session", { password });
              location.reload();
            } catch (e) {
              setError(e instanceof Error ? e.message : "Error de connexió");
              setWorking(false);
            }
          }}
        >
          <label>
            Contrasenya
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button disabled={working} className="cta">
            <LockKeyhole size={18} />
            {working ? "Entrant…" : "Entra"}
          </button>
        </form>
      </section>
    </main>
  );
}

export async function saveVoice(track: Track, file: Blob) {
  const { analyzeVoice } = await import("./voice");
  const ai = await analyzeVoice(file);
  await post("enrich", { id: track.id, ai });
  return { ...track, ai };
}

export function Uploader({
  added,
  cloud,
  destination,
  onBusy,
}: {
  added: (track: Track) => void;
  cloud: boolean;
  destination: string | null;
  onBusy: (busy: boolean) => void;
}) {
  const files = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState(""),
    [running, setRunning] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  async function enriched(track: Track, file: File) {
    try {
      setProgress("IA local · " + file.name);
      return await saveVoice(track, file);
    } catch {
      setErrors((prev) => [
        ...prev,
        file.name +
          " · Pista desada amb anàlisi bàsica. L’anàlisi de veu queda pendent.",
      ]);
      return track;
    }
  }
  async function importFiles(input: HTMLInputElement) {
    const songs = Array.from(input.files ?? []).filter((f) =>
      /\.(flac|mp3|wav)$/i.test(f.name),
    );
    input.value = "";
    setErrors([]);
    setRunning(true);
    onBusy(true);
    let done = 0;
    for (const [index, file] of songs.entries()) {
      const name = index + 1 + "/" + songs.length + " · " + file.name;
      try {
        if (file.size > 100 * 1024 * 1024)
          throw Error("El fitxer supera els 100 MiB.");
        setProgress("Preparant " + name);
        const target =
          destination ??
          folderName(file.webkitRelativePath.split("/").at(-2) ?? "");
        if (!cloud) {
          const res = await fetch("/api/local-upload", {
            method: "POST",
            headers: {
              "X-Filename": encodeURIComponent(file.name),
              "X-Folder": encodeURIComponent(target),
              "Content-Type": "application/octet-stream",
            },
            body: file,
          });
          if (!res.ok)
            throw Error(
              (await res.json().catch(() => null))?.error ||
                "No s’ha pogut importar el fitxer.",
            );
          added(await enriched(await res.json(), file));
          done++;
          continue;
        }
        const { id, token, contentType } = await (
          await post("upload", {
            ext: file.name.split(".").pop()?.toLowerCase(),
          })
        ).json();
        await put("music/" + id, file, {
          token,
          access: "private",
          contentType,
          onUploadProgress: ({ percentage }) =>
            setProgress("Pujant " + Math.round(percentage) + "% · " + name),
        });
        setProgress("Analitzant " + name);
        const track = await (
          await post("analyze", { id, name: file.name, folder: target })
        ).json();
        added(await enriched(track, file));
        done++;
      } catch (error) {
        setErrors((prev) => [
          ...prev,
          file.name +
            " · " +
            (error instanceof Error ? error.message : "Error d’importació"),
        ]);
      }
    }
    setProgress(
      songs.length
        ? "Pistes importades: " + done + " de " + songs.length
        : "No s’han trobat fitxers compatibles.",
    );
    setRunning(false);
    onBusy(false);
  }
  return (
    <div className="uploader">
      <p>
        {destination === null
          ? "Si puges una carpeta, cada cançó conservarà el nom de la carpeta que la conté."
          : destination
            ? "Destinació · " + destination
            : "Les pistes es desaran sense carpeta."}
      </p>
      <input
        hidden
        ref={files}
        type="file"
        multiple
        accept=".mp3,.wav,.flac"
        onChange={(e) => void importFiles(e.target)}
      />
      <input
        hidden
        ref={folder}
        type="file"
        multiple
        {...{ webkitdirectory: "" }}
        onChange={(e) => void importFiles(e.target)}
      />
      <div className="row">
        <button
          className="cta"
          disabled={running}
          onClick={() => files.current?.click()}
        >
          <Upload size={17} />
          Puja fitxers
        </button>
        <button
          className="library"
          disabled={running}
          onClick={() => folder.current?.click()}
        >
          <FolderOpen size={17} />
          Puja carpeta
        </button>
      </div>
      <small>MP3, WAV o FLAC · Fins a 100 MiB per pista i 15 minuts</small>
      {progress && <p aria-live="polite">{progress}</p>}
      {errors.map((e, i) => (
        <p key={i} role="alert">
          {e}
        </p>
      ))}
      {running && (
        <small>Mantén la pestanya oberta fins que acabi la importació.</small>
      )}
    </div>
  );
}
