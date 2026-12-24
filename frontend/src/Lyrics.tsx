import { useEffect, useRef, useState } from "react";
import { MicVocal, ChevronDown, Upload } from "lucide-react";
import type { Track } from "./audio";
import "./lyrics.css";

type Line = [number, number, string];
type TextTrack = { source: "whisper" | "lrc"; lines: Line[] };

export function parseLrc(raw: string, duration: number): Line[] {
  const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1] ?? 0) / 1000;
  const rows = new Map<number, string>();
  for (const line of raw.split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d+):([0-5]\d(?:[.:]\d{1,3})?)\]/g)];
    const text = line.slice(line.lastIndexOf("]") + 1).trim();
    for (const tag of tags) {
      const at = Math.max(
        0,
        Number(tag[1]) * 60 + Number(tag[2].replace(":", ".")) + offset,
      );
      if (at < duration) rows.set(at, text);
    }
  }
  const times = [...rows.keys()].sort((a, b) => a - b);
  return times
    .map((t, i): Line => [t, times[i + 1] ?? duration, rows.get(t)!])
    .filter((l) => l[2]);
}

export function Lyrics({ track, time }: { track: Track; time: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lyrics">
      <button
        className="lyrics-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <MicVocal size={16} />
        Lletra
        <ChevronDown size={16} />
      </button>
      {open && <Lines key={track.id} track={track} time={time} />}
    </div>
  );
}

function Lines({ track, time }: { track: Track; time: number }) {
  const [lyrics, setLyrics] = useState<TextTrack | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const c = new AbortController();
    fetch("/api/lyrics?id=" + encodeURIComponent(track.id), {
      signal: c.signal,
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (!c.signal.aborted) setLyrics(data);
      })
      .catch(() => {
        if (!c.signal.aborted) {
          setLyrics(null);
          setError("No s’ha pogut carregar la lletra.");
        }
      });
    return () => c.abort();
  }, [track.id]);
  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      if (file.size > 300000) throw Error();
      const lines = parseLrc(await file.text(), track.duration);
      if (!lines.length || lines.length > 600) throw Error();
      if (lyrics && !confirm("Vols substituir la lletra d’aquesta pista?"))
        return;
      const data: TextTrack = { source: "lrc", lines };
      const r = await fetch("/api/lyrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: track.id, ...data }),
      });
      if (!r.ok) throw Error();
      setLyrics(data);
    } catch {
      setError(
        "No s’ha pogut desar. Comprova que el fitxer LRC tingui marques de temps vàlides.",
      );
    } finally {
      setBusy(false);
    }
  }
  const lines = lyrics?.lines ?? [];
  const i = lines.findLastIndex(([t]) => t <= time);
  const active = i >= 0 && time < lines[i][1];
  return (
    <div className="verse">
      {lyrics ? (
        <>
          <p>{active ? lines[i][2] : "•••"}</p>
          <small>{lines[i + 1]?.[2] ?? " "}</small>
        </>
      ) : (
        <small>
          {lyrics === undefined
            ? "Carregant…"
            : "Encara no hi ha lletra. Pots importar un fitxer LRC sincronitzat."}
        </small>
      )}
      {error && <small role="alert">{error}</small>}
      <div>
        <span>
          {lyrics?.source === "whisper"
            ? "Transcripció IA · Pot contenir errors"
            : lyrics
              ? "Lletra sincronitzada"
              : ""}
        </span>
        <input
          hidden
          ref={input}
          type="file"
          accept=".lrc"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void upload(f);
          }}
        />
        <button
          disabled={busy || lyrics === undefined}
          onClick={() => input.current?.click()}
        >
          <Upload size={14} />
          Importa LRC
        </button>
      </div>
    </div>
  );
}
