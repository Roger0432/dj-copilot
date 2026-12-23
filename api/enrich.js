import { authorized } from "../lib/session.js";
import { updateTrack } from "../lib/tracks.js";

// Accept only the compact model output, never a replacement track or blob path.
export default async function enrich(req, res) {
  if (!authorized(req, res)) return;
  if (
    req.method !== "POST" ||
    !/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")
  )
    return res.status(405).end();
  const { id, ai } = req.body ?? {};
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(mp3|wav|flac)$/.test(id) ||
    ai?.model !== "effnet-voice-v1" ||
    !Array.isArray(ai.voice) ||
    !ai.voice.length ||
    ai.voice.length > 451 ||
    ai.voice.some((x) => !Number.isInteger(x) || x < 0 || x > 100)
  )
    return res.status(400).end();
  try {
    const ok = await updateTrack(id, {
      ai: { model: ai.model, voice: ai.voice },
    });
    return res.status(ok ? 200 : 409).json({ ok });
  } catch {
    return res.status(502).json({ ok: false });
  }
}
