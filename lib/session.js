import { createHmac, timingSafeEqual } from "node:crypto";
export function sign(expires) {
  return createHmac("sha256", process.env.DJ_PASSWORD_HASH)
    .update(String(expires))
    .digest("hex");
}
export function authorized(req, res) {
  const [expires, mac] = (req.cookies.dj || "").split(".");
  if (
    !process.env.DJ_PASSWORD_HASH ||
    !(Number(expires) > Date.now()) ||
    !/^[a-f0-9]{64}$/.test(mac) ||
    !timingSafeEqual(Buffer.from(mac), Buffer.from(sign(expires)))
  ) {
    res.status(401).end();
    return false;
  }
  return true;
}
