import { memo, useEffect, useRef, useState } from "react";
import type { Track } from "./audio";
import { normalize } from "./catalog";

const jobs = new Map<string, Promise<string>>();
let nextRequest = 0;
function clean(value: string) {
  return normalize(value)
    .replace(/\s*[(\[].*?[)\]]/g, "")
    .replace(/\s+feat\..*/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
async function search(title: string, artist: string, key: string) {
  try {
    const cached = JSON.parse(localStorage.getItem(key) || "null");
    if (cached?.expires > Date.now()) return String(cached.url);
  } catch {}
  const wait = Math.max(0, nextRequest - Date.now());
  nextRequest = Date.now() + wait + 3100;
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  const query = new URLSearchParams({
    term: artist + " " + title,
    entity: "song",
    country: "es",
    limit: "10",
  });
  const res = await fetch("https://itunes.apple.com/search?" + query, {
    referrerPolicy: "no-referrer",
    priority: "low",
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw Error();
  const data: {
    results: {
      trackName: string;
      artistName: string;
      artworkUrl100?: string;
    }[];
  } = await res.json();
  const hit = data.results.find((r) => {
    const a = clean(r.artistName);
    return (
      clean(r.trackName) === title &&
      a &&
      (a === artist || artist.startsWith(a + " ") || a.startsWith(artist + " "))
    );
  });
  const url = hit?.artworkUrl100?.replace("100x100bb", "300x300bb") || "";
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ url, expires: Date.now() + (url ? 30 : 1) * 86400000 }),
    );
  } catch {}
  return url;
}
export function artwork(t: Track) {
  const title = clean(t.title),
    artist = clean(t.artist);
  if (t.demo || !title || !artist) return Promise.resolve("");
  const key = "dj.art." + artist + "/" + title;
  if (!jobs.has(key))
    jobs.set(
      key,
      search(title, artist, key).catch(() => {
        jobs.delete(key);
        return "";
      }),
    );
  return jobs.get(key)!;
}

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
