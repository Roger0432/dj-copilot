import assert from "node:assert/strict";
import { chromium } from "playwright";
const browser = await chromium.launch({ args: ["--mute-audio"] });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  const tracks = ["Onada", "Estiu", "Vent"].map((title, i) => ({
    id: String(i),
    title,
    artist: "Banda",
    duration: 122,
    key: "1B",
    bpm: 120,
    folder: "",
    peaks: [0.3],
    beats: [0],
    bars: [0],
    sections: { intro: 0, verse: 10, drop: 40, outro: 100 },
  }));
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.setDefaultTimeout(6000);
  await page.route("**/api/tracks", (r) =>
    r.fulfill({ json: tracks, headers: { "X-DJ-Cloud": "1" } }),
  );
  await page.route("**/api/artist?*", (r) =>
    r.fulfill({ json: { url: "/favicon.svg" } }),
  );
  await page.route("https://itunes.apple.com/**", (r) =>
    r.fulfill({
      json: {
        results: tracks.map((t) => ({
          artistName: t.artist,
          trackName: t.title,
          primaryGenreName: "Rock",
        })),
      },
    }),
  );
  await page.route("**/api/library", (r) => {
    const op = r.request().postDataJSON();
    assert.equal(op.action, "move");
    tracks
      .filter((t) => op.ids.includes(t.id))
      .forEach((t) => (t.folder = op.folder));
    return r.fulfill({ json: { ok: true } });
  });
  await page.goto(
    (process.env.APP_URL || "http://127.0.0.1:8086") + "/biblioteca",
  );
  const button = (name, root = page) =>
    root.getByRole("button", { name, exact: true });
  const modal = page.locator("dialog[open]");
  const close = () => modal.waitFor({ state: "detached" });
  await page.locator(".artist-strip img").waitFor();
  await page.locator(".filter-choice select").selectOption("genre:Rock");
  await page.getByLabel("Selecciona Onada", { exact: true }).check();
  await button("Nova carpeta").click();
  await modal.getByLabel("Nom de la carpeta").fill("Ruta");
  await button("Crea la carpeta").click();
  await close();
  await button("Afegeix cançons").click();
  await modal.getByText("Vent", { exact: false }).first().click();
  await button("Afegeix a la carpeta").click();
  await close();
  assert.equal(await page.locator(".record").count(), 2);
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await button("Elimina carpeta").click();
  await button("Elimina la carpeta", modal).click();
  await close();
  assert.equal(await page.locator(".record").count(), 3);
  assert(tracks.every((t) => !t.folder));
  assert.deepEqual(errors, []);
  console.log(
    "Artist photos, genre, custom folder creation, addition and removal OK",
  );
} finally {
  await browser.close();
}
