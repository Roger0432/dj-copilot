import { list, get } from "@vercel/blob";
import { authorized } from "../lib/session.js";

export default async function tracks(req, res) {
  res.setHeader("X-DJ-Cloud", "1");
  if (!authorized(req, res)) return;
  const items = [];
  let cursor;
  do {
    const page = await list({ prefix: "tracks/", cursor, limit: 12 });
    const batch = await Promise.all(
      page.blobs.map(async (file) => {
        const data = await get(file.pathname, { access: "private" });
        if (!data || data.statusCode !== 200) throw Error("Missing metadata");
        return new Response(data.stream).json();
      }),
    );
    items.push(...batch);
    cursor = page.cursor;
  } while (cursor);
  res.json(items.sort((a, b) => a.title.localeCompare(b.title, "ca")));
}
