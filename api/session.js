import { createHash, timingSafeEqual } from "node:crypto";
import { sign } from "../lib/session.js";
export default function session(req, res) {
  if (req.method === "DELETE") {
    res.setHeader(
      "Set-Cookie",
      "dj=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
    );
    return res.status(204).end();
  }
  if (
    req.method !== "POST" ||
    !req.headers["content-type"]?.startsWith("application/json")
  )
    return res.status(405).end();
  const expected = process.env.DJ_PASSWORD_HASH;
  if (!expected) return res.status(503).end();
  const pw = req.body?.password;
  if (
    typeof pw !== "string" ||
    !timingSafeEqual(
      createHash("sha256").update(pw).digest(),
      Buffer.from(expected, "hex"),
    )
  )
    return res.status(401).end();
  const expires = Date.now() + 7 * 86400000;
  res.setHeader(
    "Set-Cookie",
    "dj=" +
      expires +
      "." +
      sign(expires) +
      "; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800",
  );
  res.status(204).end();
}
