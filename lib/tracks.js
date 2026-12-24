import { BlobNotFoundError, get, head, put } from "@vercel/blob";

export async function readTrack(pathname) {
  // Metadata is mutable. Never serve a cached version after editing or deleting.
  const result = await get(pathname, {
    access: "private",
    useCache: false,
    headers: { "Accept-Encoding": "identity" },
  });
  if (!result) return null;
  const track = await new Response(result.stream).json();
  return { track: { folder: "", ...track }, etag: result.blob.etag };
}

export async function updateTrack(id, changes) {
  const pathname = `tracks/${id}.json`;
  // Capture the storage version before reading. Delivery proxies may omit
  // or weaken the HTTP ETag for a compressed JSON representation.
  const version = await head(pathname).catch((err) => {
    if (err instanceof BlobNotFoundError) return null;
    throw err;
  });
  if (!version) return false;
  if (!version.etag) throw new Error("Missing storage version");
  const current = await readTrack(pathname);
  if (!current || current.track.id !== id) return false;
  if (changes.lyrics?.source === "whisper" && current.track.lyrics) return true;
  // Conditional replacement protects against simultaneous edits and deletes.
  await put(pathname, JSON.stringify({ ...current.track, ...changes }), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
    ifMatch: version.etag,
  });
  return true;
}

// Keep file operations bounded even when processing the whole collection.
export async function mapTracks(items, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += 12) {
    results.push(...(await Promise.all(items.slice(i, i + 12).map(fn))));
  }
  return results;
}
