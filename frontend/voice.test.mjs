import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  // Exercise real WASM inference while isolating all API calls from the library.
  let voice;
  const track = {
    id: "test",
    title: "Test",
    artist: "Test",
    duration: 128,
    bpm: 120,
    peaks: [],
    bars: [0],
    sections: { intro: 0, verse: 10, drop: 20, outro: 118 },
  };
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url()).pathname;
    if (url === "/api/tracks") return route.fulfill({ json: [] });
    if (url === "/api/local-upload") return route.fulfill({ json: track });
    if (url === "/api/enrich") {
      voice = route.request().postDataJSON().ai.voice;
      return route.fulfill({ json: { ok: true } });
    }
    return route.abort();
  });
  await page.goto(
    (process.env.APP_URL || "http://127.0.0.1:8086") + "/biblioteca",
  );
  await page.getByRole("button", { name: "Puja música" }).click();
  await page
    .locator("dialog input[type=file]")
    .first()
    .setInputFiles("../music/demo/01 Solstice - Neon Horizon.flac");
  await page
    .getByText("Pistes importades", { exact: false })
    .waitFor({ timeout: 150000 });
  assert.equal(voice?.length, 64);
  assert(
    voice.every(
      (value) => Number.isInteger(value) && value >= 0 && value <= 100,
    ),
  );
  console.log("Browser vocal inference OK");
} finally {
  await browser.close();
}
