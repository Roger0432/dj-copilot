import { BlobPreconditionFailedError, del } from "@vercel/blob";
import { authorized } from "../lib/session.js";
import { mapTracks, updateTrack } from "../lib/tracks.js";

const trackId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(mp3|wav|flac)$/;

function validField(value, limit) {
  return (
    typeof value === "string" &&
    !/[\x00-\x1f\x7f]/.test(value) &&
    [...value.trim()].length <= limit
  );
}

function parseChanges(body) {
  const { action, title, artist, folder } = body;
  if (!["edit", "move", "delete"].includes(action)) return null;
  const ids = action === "edit" ? [body.id] : body.ids;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    !ids.every((id) => typeof id === "string" && trackId.test(id))
  )
    return null;
  const changes = {};
  if (action !== "delete") {
    if (!validField(folder, 80) || /[\\/]/.test(folder)) return null;
    changes.folder = folder.trim();
  }
  if (action === "edit") {
    if (
      ![title, artist].every((value) => validField(value, 512) && value.trim())
    )
      return null;
    changes.title = title.trim();
    changes.artist = artist.trim();
    if (body.genre !== undefined) {
      if (!validField(body.genre, 80)) return null;
      changes.genre = body.genre.trim();
    }
  }
  return { action, ids: [...new Set(ids)], changes };
}

export default async function library(req, res) {
  if (!authorized(req, res)) return;
  const error = (code, message, failed) =>
    res.status(code).json({ ok: false, error: message, failed });
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return error(405, "Cal fer servir POST.");
  }
  if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) {
    return error(415, "Cal enviar JSON.");
  }
  const request = parseChanges(req.body ?? {});
  if (!request) return error(400, "Revisa les pistes i els noms indicats.");
  const { action, ids, changes } = request;
  const statuses = await mapTracks(ids, async (id) => {
    try {
      if (action === "delete") {
        await del([`music/${id}`, `tracks/${id}.json`]);
      } else if (!(await updateTrack(id, changes))) {
        return 409;
      }
      return 200;
    } catch (e) {
      console.warn("Library operation failed", action, e?.name);
      return e instanceof BlobPreconditionFailedError ? 409 : 502;
    }
  });
  const failed = ids.filter((_, i) => statuses[i] !== 200);
  if (failed.length) {
    if (statuses.includes(502)) {
      return error(
        502,
        "No s’han pogut confirmar tots els canvis. Torna-ho a provar.",
        failed,
      );
    }
    return error(
      409,
      "La biblioteca ha canviat. Actualitza-la i torna-ho a provar.",
      failed,
    );
  }
  return res.json({ ok: true });
}
