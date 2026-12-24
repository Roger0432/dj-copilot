// node --test lib/library.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import library from "../api/library.js";
import tracks from "../api/tracks.js";
import { sign } from "./session.js";

process.env.DJ_PASSWORD_HASH = "test-only";
process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_localtest_000";
delete process.env.BLOB_STORE_ID;
delete process.env.VERCEL_OIDC_TOKEN;

const expires = Date.now() + 60000;
const cookies = { dj: expires + "." + sign(expires) };
async function call(body, options = {}) {
  const req = {
    method: "POST",
    headers: { "content-type": "application/json" },
    cookies,
    body,
    ...options,
  };
  const res = {
    code: 200,
    setHeader() {},
    end() {},
    status(code) {
      this.code = code;
      return this;
    },
    json(value) {
      this.value = value;
    },
  };
  await (body ? library : tracks)(req, res);
  return res;
}

test("unauthorized and malformed requests never reach storage", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    assert.fail("Unexpected Blob request"),
  );
  const del = { action: "delete", ids: [randomUUID() + ".mp3"] };
  assert.equal((await call(del, { cookies: {} })).code, 401);
  assert.equal((await call(del, { method: "GET" })).code, 405);
  assert.equal((await call(del, { headers: {} })).code, 415);
  assert.equal(
    (await call({ ...del, ids: [...del.ids, "../invalid"] })).code,
    400,
  );
  assert.equal(
    (await call({ ...del, action: "move", folder: "A/B" })).code,
    400,
  );
  assert.equal(
    (
      await call({
        action: "edit",
        id: del.ids[0],
        title: " ",
        artist: "DJ",
        folder: "",
      })
    ).code,
    400,
  );
  assert.equal(fetch.mock.callCount(), 0);
});

test("list, edit, move and delete with a simulated Blob store", async (t) => {
  const id = randomUUID() + ".flac",
    missing = randomUUID() + ".wav";
  const pathname = "tracks/" + id + ".json";
  const dsp = { peaks: [0.3, 0.5], beats: [0, 0.5], bpm: 120 };
  let track = { id, title: "Test", artist: "DJ", ...dsp };
  let etag = "v1",
    reads = 0;
  const removed = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    if (url.pathname === "/api/blob") {
      if (url.searchParams.has("url")) {
        return Response.json({ pathname, etag });
      }
      return Response.json({
        blobs: [
          { pathname, etag },
          { pathname: "tracks/" + missing + ".json" },
        ],
      });
    }
    if (init.method === "GET") {
      if (url.pathname !== "/" + pathname)
        return new Response(null, { status: 404 });
      assert.equal(url.searchParams.get("cache"), "0");
      reads++;
      return Response.json(track, { headers: reads === 1 ? { etag } : {} });
    }
    if (init.method === "PUT") {
      assert.equal(init.headers["x-if-match"], etag);
      assert.equal(url.searchParams.get("pathname"), pathname);
      track = JSON.parse(init.body);
      etag = randomUUID();
      return Response.json({ etag, pathname });
    }
    assert.equal(url.pathname, "/api/blob/delete");
    removed.push(...JSON.parse(init.body).urls);
    return Response.json({});
  });
  assert.deepEqual((await call()).value, [
    { ...track, folder: "", hasLyrics: false },
  ]);
  await call();
  assert.equal(reads, 1);
  const fields = {
    title: "Nou",
    artist: "Artista",
    folder: "Sessió",
    genre: "House",
  };
  assert.deepEqual(
    (await call({ action: "edit", id, ...fields, bpm: 1 })).value,
    { ok: true },
  );
  assert.deepEqual((await call()).value, [
    { id, ...fields, ...dsp, hasLyrics: false },
  ]);
  const partial = await call({
    action: "move",
    ids: [id, missing],
    folder: "",
  });
  assert.equal(partial.code, 409);
  assert.deepEqual(partial.value.failed, [missing]);
  assert.equal(track.folder, "");
  assert.deepEqual((await call({ action: "delete", ids: [id, id] })).value, {
    ok: true,
  });
  assert.deepEqual(removed, ["music/" + id, pathname]);
});
