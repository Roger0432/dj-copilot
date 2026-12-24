import { authorized } from "../lib/session.js";
import { readTrack, updateTrack } from "../lib/tracks.js";

export default async function lyrics(req, res) {
  if (!authorized(req, res)) return;
  const id = req.method === "GET" ? req.query.id : req.body?.id;
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(mp3|wav|flac)$/.test(id)
  )
    return res.status(400).end();
  try {
    if (req.method === "GET") {
      const data = await readTrack("tracks/" + id + ".json");
      return res.json(data?.track.lyrics ?? null);
    }
    if (
      req.method !== "POST" ||
      !/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")
    )
      return res.status(405).end();
    const { source, lines } = req.body;
    if (
      !["whisper", "lrc"].includes(source) ||
      !Array.isArray(lines) ||
      !lines.length ||
      lines.length > 600 ||
      lines.some(
        (l, i) =>
          !Array.isArray(l) ||
          l.length !== 3 ||
          !Number.isFinite(l[0]) ||
          !Number.isFinite(l[1]) ||
          l[0] < 0 ||
          l[1] <= l[0] ||
          l[1] > 902 ||
          (i > 0 && l[0] <= lines[i - 1][0]) ||
          typeof l[2] !== "string" ||
          !l[2].trim() ||
          l[2].length > 240,
      )
    )
      return res.status(400).end();
    const ok = await updateTrack(id, { lyrics: { source, lines } });
    return res.status(ok ? 200 : 409).json({ ok });
  } catch {
    return res.status(502).end();
  }
}
