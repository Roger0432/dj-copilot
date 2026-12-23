import { issueSignedToken, presignUrl } from "@vercel/blob";
import { authorized } from "../lib/session.js";
export default async function audio(req, res) {
  if (!authorized(req, res)) return;
  const id = req.query.id;
  if (typeof id !== "string" || !/^[a-f0-9-]{36}\.(mp3|wav|flac)$/.test(id))
    return res.status(400).end();
  const pathname = "music/" + id;
  const token = await issueSignedToken({
    pathname,
    operations: ["get"],
    validUntil: Date.now() + 300000,
  });
  const { presignedUrl } = await presignUrl(token, {
    access: "private",
    operation: "get",
    pathname,
  });
  res.redirect(307, presignedUrl);
}
