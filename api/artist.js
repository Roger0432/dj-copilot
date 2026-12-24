import { authorized } from "../lib/session.js";
export default async function portrait(req, res) {
  if (!authorized(req, res)) return;
  const name = req.query.name;
  if (typeof name !== "string" || !name.trim() || name.length > 160)
    return res.status(400).end();
  try {
    const query = new URLSearchParams({ q: name, limit: "5" });
    const result = await fetch(
      "https://api.deezer.com/search/artist?" + query,
      { signal: AbortSignal.timeout(5000) },
    );
    const { data } = await result.json();
    const artist = data?.find(
      (a) => a.name.toLowerCase() === name.trim().toLowerCase(),
    );
    return res.json({ url: artist?.picture_medium ?? "" });
  } catch {
    return res.json({ url: "" });
  }
}
