import { chromium } from "playwright";
import assert from "node:assert/strict";

// Use short synthetic songs. No library reads or writes are needed.
const tracks = ["Riu", "Mar", "Llac", "Nit", "Sol", "Cel", "Prat", "Vall"].map(
  (title, i) => ({
    title,
    artist: i === 5 ? "Àlex" : "DJ " + i,
    id: "test-" + i,
    folder: i > 5 ? "Ruta" : "",
    duration: 16,
    bpm: 120,
    key: i === 1 ? "2A" : "8B",
    beats: Array.from({ length: 32 }, (_, n) => n / 2),
    bars: [0, 2, 4, 6, 8, 10, 12, 14],
    sections: { intro: 0, verse: 4, drop: 8, outro: 12 },
    peaks: Array(720).fill(0.6),
  }),
);
function tone(hz) {
  const rate = 16000,
    samples = 16 * rate,
    buf = Buffer.alloc(44 + samples * 2);
  buf.write("RIFF");
  buf.writeUInt32LE(buf.length - 8, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    buf.writeInt16LE(
      4000 * Math.sin((i * 2 * Math.PI * hz) / rate),
      44 + i * 2,
    );
  return buf;
}
const browser = await chromium.launch({ args: ["--mute-audio"] });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
// Inspect the rendered master rather than relying solely on UI state.
await page.addInitScript(() => {
  const original = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (destination, ...args) {
    if (destination === this.context.destination && !window.probe) {
      const analyser = this.context.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0;
      original.call(this, analyser);
      window.probe = () => {
        const bins = new Float32Array(analyser.frequencyBinCount);
        analyser.getFloatFrequencyData(bins);
        return [220, 270, 320].map(
          (hz) =>
            bins[Math.round((hz * analyser.fftSize) / this.context.sampleRate)],
        );
      };
    }
    return original.call(this, destination, ...args);
  };
});
const errors = [];
page.on("pageerror", (err) => errors.push(err.message));
await page.route("**/api/tracks", (route) =>
  route.fulfill({ json: tracks, headers: { "X-DJ-Cloud": "1" } }),
);
await page.route("**/api/audio/*", (route) =>
  route.fulfill({
    body: tone(220 + 50 * Number(route.request().url().at(-1))),
    contentType: "audio/wav",
  }),
);
const cdp = await page.context().newCDPSession(page);
const button = (name, root = page) =>
  root.getByRole("button", { name, exact: true });
async function swipe(row, sign = 1) {
  await row.scrollIntoViewIfNeeded();
  const box = await row.boundingBox();
  const touch = (type, dx) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchEnd"
          ? []
          : [
              {
                x: box.x + box.width / 2 + sign * dx,
                y: box.y + box.height / 2,
              },
            ],
    });
  await touch("touchStart", 0);
  for (let i = 1; i <= 5; i++) await touch("touchMove", i * 18);
  await touch("touchEnd", 0);
}
const queued = page.locator(".queued .track");
const modal = page.locator("dialog[open]");
page.setDefaultTimeout(7500);
try {
  await page.goto(process.env.APP_URL || "http://127.0.0.1:8086");
  for (const mode of ["Precís", "Festa", "Creatiu", "Natural"]) {
    await button(mode).click();
    assert.equal(await button(mode).getAttribute("aria-pressed"), "true");
  }
  await button("Afegeix pistes").click();
  const query = modal.getByRole("searchbox");
  await query.fill("alex");
  assert.equal(await modal.locator(".pick-item").count(), 1);
  await swipe(modal.locator(".pick-item"));
  await button("Treu de la cua Cel", modal).waitFor();
  await query.fill("rut");
  await swipe(modal.locator(".pick-folder"));
  await button("Treu de la cua Vall", modal).waitFor();
  await button("Tanca").click();
  assert.equal(await queued.count(), 7);
  await swipe(queued.filter({ hasText: "Cel" }), -1);
  await queued.filter({ hasText: "Cel" }).waitFor({ state: "detached" });
  assert.equal(await queued.count(), 6);
  await button("Biblioteca").click();
  await swipe(page.locator(".record").filter({ hasText: "Cel" }));
  await button("Treu de la cua Cel").waitFor();
  assert.equal(await modal.count(), 0);
  await button("Mesclador").click();
  console.log("Search, folder, and touch gestures OK");
  const choice = page.locator(".styles [aria-pressed=true]");
  assert.equal(await choice.innerText(), "Amb eco");
  await button("Reprodueix").click();
  await page.getByText(/^Mescla a /).waitFor();
  await button("Treu de la cua Mar").click();
  await page.getByText(/Entrada o sortida curta/).waitFor();
  assert.equal(await choice.innerText(), "Mescla suau");
  await button("Amb eco").click();
  await button("Restableix").click();
  const auto = page.getByRole("switch", { name: "Mescla automàtica" });
  await auto.click();
  assert.equal(await auto.getAttribute("aria-checked"), "false");
  await auto.click();
  await button("Pausa").click();
  await button("Reprodueix").click();
  await page.getByText("EN TRANSICIÓ").waitFor({ timeout: 13500 });
  await page.waitForTimeout(3600);
  const [outgoing, cancelled, incoming] = await page.evaluate(() =>
    window.probe(),
  );
  console.log("Master levels (dB)", outgoing, cancelled, incoming);
  assert(
    outgoing > -70 &&
      incoming > -70 &&
      cancelled < Math.min(outgoing, incoming) - 24,
  );
  await page
    .getByRole("heading", { name: "Llac", exact: true })
    .waitFor({ timeout: 11500 });
  assert.equal(await button("Restableix").count(), 0);
  assert.equal(await choice.innerText(), "Mescla suau");
  // The next pair should transition without touching any mix control,
  // even when the mixer view and its playback timer are unmounted.
  await button("Biblioteca").click();
  await button("Pausa Nit").waitFor({ timeout: 14500 });
  await button("Mesclador").click();
  assert.equal(await page.locator("h1").innerText(), "Nit");
  const memory = () =>
    page.evaluate(() => JSON.parse(sessionStorage.getItem("dj.mixes")));
  assert.deepEqual(
    (await memory()).map((p) => p.to),
    ["test-2", "test-3"],
  );
  await button("Creatiu").click();
  await page.reload();
  await page.locator(".mix-memory").waitFor();
  assert.equal(await button("Creatiu").getAttribute("aria-pressed"), "true");
  await button("Esborra la memòria de sessió").click();
  await page.locator(".mix-memory").waitFor({ state: "detached" });
  assert.deepEqual(await memory(), []);
  assert.deepEqual(errors, []);
  console.log("Automatic transition and live rescheduling OK");
} catch (e) {
  console.log(errors);
  console.log((await page.locator("body").innerText()).slice(0, 700));
  throw e;
} finally {
  await browser.close();
}
