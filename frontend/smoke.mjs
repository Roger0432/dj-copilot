import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ args: ["--mute-audio"] });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (dest, ...args) {
      if (dest === this.context.destination) window.audioContext = this.context;
      return connect.call(this, dest, ...args);
    };
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.APP_URL || "http://127.0.0.1:8086");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Reprodueix").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "../data/desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "../data/mobile.png", fullPage: true });
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await button("Biblioteca").click();
  await button("Afegeix Daybreak").click();
  await button("Mesclador").click();
  await button("Ordenar cua intel·ligentment").click();
  await button("Reprodueix").click();
  await button("Pausa").click();
  await button("Reprodueix").click();
  for (const style of [
    "Mescla suau",
    "De festa",
    "Amb eco",
    "Frenada de vinil",
  ]) {
    const title = await page.locator("h1").innerText();

    await button(style).click();
    await button("Mescla al següent compàs").click();
    await page.getByText("EN TRANSICIÓ").waitFor();
    await page.getByText("SONANT ARA").waitFor({ timeout: 45000 });
    assert.notEqual(await page.locator("h1").innerText(), title);
    console.log(style, "OK");
  }
  console.log(
    "Output stats",
    await page.evaluate(() => ({
      baseLatency: window.audioContext.baseLatency,
      ...window.audioContext.playbackStats?.toJSON(),
    })),
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
