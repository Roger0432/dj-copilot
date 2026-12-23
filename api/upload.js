import { randomUUID } from "node:crypto";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { authorized } from "../lib/session.js";

export default async function upload(req, res) {
  if (!authorized(req, res)) return;
  if (req.method !== "POST") return res.status(405).end();
  const ext = req.body?.ext;
  const types = { mp3: "audio/mpeg", flac: "audio/flac", wav: "audio/wav" };
  if (typeof ext !== "string" || !Object.hasOwn(types, ext))
    return res.status(400).end();
  const id = randomUUID() + "." + ext;
  const token = await generateClientTokenFromReadWriteToken({
    pathname: "music/" + id,
    allowedContentTypes: [types[ext]],
    maximumSizeInBytes: 100 * 1024 * 1024,
    validUntil: Date.now() + 900000,
    allowOverwrite: false,
    addRandomSuffix: false,
  });
  res.json({ id, token, contentType: types[ext] });
}
