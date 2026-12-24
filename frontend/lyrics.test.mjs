import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ args: ["--mute-audio"] });
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let data = null;
  await page.route("**/api/lyrics*", (r) => {
    if (r.request().method() === "POST") {
      data = r.request().postDataJSON();
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: data });
  });
  await page.goto(process.env.APP_URL || "http://127.0.0.1:8086");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Lletra").click();
  await button("Importa LRC").waitFor();
  await page
    .locator(".lyrics input")
    .setInputFiles({
      name: "test.lrc",
      mimeType: "text/plain",
      buffer: Buffer.from("[00:00.00]A\n[00:02.30][00:14.00]B\n[00:07.00]C"),
    });
  const line = page.locator(".verse p");
  await line.waitFor();
  assert.equal(await line.innerText(), "A");
  assert.equal(data.lines.length, 4);
  await button("Reprodueix").click();
  await page.locator(".verse p").filter({ hasText: "B" }).waitFor();
  await button("Pausa").click();
  await page
    .getByRole("button", { name: "Reprodueix", exact: true, disabled: false })
    .waitFor();
  await page
    .getByLabel("Posició", { exact: true })
    .click({ position: { x: 33, y: 20 } });

  await line.filter({ hasText: "C" }).waitFor({ timeout: 4000 });
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("Timed lines, LRC, pause and seek OK");
} finally {
  await browser.close();
}
