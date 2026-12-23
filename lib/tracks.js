import { get, put } from "@vercel/blob";

export async function readTrack(pathname) {
  // Metadata is mutable. Never serve a cached version after editing or deleting.
  const result = await get(pathname, { access: "private", useCache: false });
  if (!result) return null;
  const track = await new Response(result.stream).json();
  return { track: { folder: "", ...track }, etag: result.blob.etag };
}

export async function updateTrack(id, changes) {
  const pathname = `tracks/${id}.json`;
  const current = await readTrack(pathname);
  if (!current || current.track.id !== id || !current.etag) return false;
  // Conditional replacement protects against simultaneous edits and deletes.
  await put(pathname, JSON.stringify({ ...current.track, ...changes }), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    ifMatch: current.etag,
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
