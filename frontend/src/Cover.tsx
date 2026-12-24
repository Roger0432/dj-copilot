import { memo, useEffect, useRef, useState } from "react";
import type { Track } from "./audio";
import { normalize } from "./catalog";

type Album = { url: string; genre: string };
const empty = { url: "", genre: "" };
const jobs = new Map<string, Promise<Album>>();
let nextRequest = 0;
function clean(value: string) {
  return normalize(value)
    .replace(/\s*[(\[].*?[)\]]/g, "")
    .replace(/\s+feat\..*/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
type Hit = {
  trackName: string;
  artistName: string;
  artworkUrl100?: string;
  primaryGenreName?: string;
};
const catalogs = new Map<string, Promise<Hit[]>>();
async function lookup(artist: string, title?: string): Promise<Hit[]> {
  const wait = Math.max(0, nextRequest - Date.now());
  nextRequest = Date.now() + wait + 3100;
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  const query = new URLSearchParams({
    term: title ? artist + " " + title : artist,
    entity: "song",
    country: "es",
    limit: title ? "10" : "200",
  });
  if (!title) query.set("attribute", "artistTerm");
  const res = await fetch("https://itunes.apple.com/search?" + query, {
    referrerPolicy: "no-referrer",
    priority: "low",
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw Error();
  return (await res.json()).results;
}
async function search(
  title: string,
  artist: string,
  key: string,
): Promise<Album> {
  try {
    const cached = JSON.parse(localStorage.getItem(key) || "null");
    if (cached?.expires > Date.now()) return cached;
  } catch {}
  if (!catalogs.has(artist))
    catalogs.set(
      artist,
      lookup(artist).catch(() => {
        catalogs.delete(artist);
        return [];
      }),
    );
  const match = (r: Hit) => {
    const a = clean(r.artistName);
    return (
      clean(r.trackName) === title &&
      a &&
      (" " + a + " ").includes(" " + artist + " ")
    );
  };
  const hit =
    (await catalogs.get(artist)!).find(match) ??
    (await lookup(artist, title)).find(match);
  const url = hit?.artworkUrl100?.replace("100x100bb", "300x300bb") || "";
  const names: Record<string, string> = {
    "Alternativa para adultos": "Alternativa per a adults",
    "Alternativa y rock en español": "Alternativa i rock en castellà",
    Electrónica: "Electrònica",
    "Música urbana": "Urbana",
    "Hip-hop/Rap": "Hip-hop i rap",
  };
  const genre = hit?.primaryGenreName
    ? (names[hit.primaryGenreName] ?? hit.primaryGenreName)
    : "";
  try {
    localStorage.setItem(
      key,
      JSON.stringify({
        url,
        genre,
        expires: Date.now() + (url ? 30 : 1) * 86400000,
      }),
    );
  } catch {}
  return { url, genre };
}
export function album(t: Track) {
  const title = clean(t.title),
    artist = clean(t.artist);
  if (t.demo || !title || !artist) return Promise.resolve(empty);
  const key = "dj.album." + artist + "/" + title;
  if (!jobs.has(key))
    jobs.set(
      key,
      search(title, artist, key).catch(() => {
        jobs.delete(key);
        return empty;
      }),
    );
  return jobs.get(key)!;
}

export async function artwork(t: Track) {
  return (await album(t)).url;
}
const portraits = new Map<string, Promise<string>>();
export const Portrait = memo(function Portrait({
  name,
  demo,
}: {
  name: string;
  demo: boolean;
}) {
  const el = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (demo) return;
    let live = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      if (!portraits.has(name))
        portraits.set(
          name,
          fetch("/api/artist?name=" + encodeURIComponent(name), {
            priority: "low",
          })
            .then((r) => r.json())
            .then((data) => data.url)
            .catch(() => ""),
        );
      void portraits.get(name)!.then((src) => {
        if (live) setUrl(src);
      });
    });
    observer.observe(el.current!);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [name, demo]);
  return (
    <span ref={el} className="portrait" aria-hidden="true">
      {url ? (
        <img src={url} alt="" onError={() => setUrl("")} />
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
});
export const Cover = memo(function Cover({ track }: { track: Track }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [image, setImage] = useState<{ track: Track; url: string }>();
  useEffect(() => {
    let live = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void artwork(track).then((url) => {
        if (live && url) setImage({ track, url });
      });
    });
    observer.observe(ref.current!);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [track]);
  const hue = Array.from(track.id).reduce(
    (h, c) => (h * 31 + c.charCodeAt(0)) % 360,
    0,
  );
  return (
    <span
      className="cover"
      ref={ref}
      aria-hidden="true"
      style={{
        background:
          "radial-gradient(circle at 65% 38%, #ffe1af 0 12%,transparent 13%),linear-gradient(155deg,transparent 58%,#120c2dbb 59% 68%,#130e28 69%),linear-gradient(25deg,hsl(" +
          hue +
          " 80% 60%),#26163a)",
      }}
    >
      {image?.track === track && (
        <img
          src={image.url}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImage(undefined)}
        />
      )}
    </span>
  );
});
