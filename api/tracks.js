import { list } from "@vercel/blob";
import { authorized } from "../lib/session.js";
import { mapTracks, readTrack } from "../lib/tracks.js";

// Warm functions can reuse metadata only if the current listing still reports
// the same version. A fresh listing also detects new uploads and removals.
const cache = new Map();
async function loadTrack(file) {
  const cached = cache.get(file.pathname);
  if (file.etag && cached?.etag === file.etag) return cached.track;
  const data = await readTrack(file.pathname);
  if (!data) return null; // Deleted between list() and get().
  if (cache.size >= 256) cache.delete(cache.keys().next().value);
  const { lyrics, ...meta } = data.track;
  const track = { ...meta, hasLyrics: Boolean(lyrics) };
  cache.set(file.pathname, { etag: data.etag, track });
  return track;
}

export default async function tracks(req, res) {
  res.setHeader("X-DJ-Cloud", "1");
  if (!authorized(req, res)) return;
  const items = [];
  let cursor;
  do {
    const page = await list({ prefix: "tracks/", cursor });
    const batch = await mapTracks(page.blobs, loadTrack);
    items.push(...batch.filter(Boolean));
    cursor = page.cursor;
  } while (cursor);
  res.json(items.sort((a, b) => a.title.localeCompare(b.title, "ca")));
}
