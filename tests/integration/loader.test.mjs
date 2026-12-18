import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "../../tools/serve.mjs";
import { createLoader } from "../../cms/src/core/loader.js";
import { guardManifest } from "../../cms/src/core/guards.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");

async function withServer(siteRoot, fn) {
  const server = await startServer(siteRoot, { port: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    return await fn(base);
  } finally {
    await server.close();
  }
}

test("T-LOAD (integration): manifest + the three data files load from serve.mjs", async () => {
  await withServer(path.join(REPO, "sites", "sunrise-kirana"), async (base) => {
    const requests = [];
    const fetchFn = async (url, options) => {
      requests.push(url);
      return fetch(new URL(url, base), options);
    };
    const loader = createLoader({
      fetchFn,
      paths: { data: "/data/", imageOrigins: [] },
      sleepFn: async () => {},
    });
    const manifest = await loader.loadManifest();
    assert.equal(manifest.ok, true);
    const guarded = guardManifest(manifest.value);
    assert.notEqual(guarded.value, null);
    const loaded = await loader.loadDataFiles(guarded.value);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.value.resynced, false);
    assert.ok(Array.isArray(loaded.value.catalog.products));
    assert.equal(loaded.value.catalog.products.length, 60);
    assert.ok(requests.includes("/data/manifest.json"));
  });
});

test("T-RESYNC (integration): the datafile-404-race scenario fails once, without looping", async () => {
  await withServer(path.join(REPO, "fixtures", "scenarios", "datafile-404-race"), async (base) => {
    let manifestRequests = 0;
    const fetchFn = async (url, options) => {
      const full = new URL(url, base);
      if (full.pathname.endsWith("manifest.json")) manifestRequests += 1;
      return fetch(full, options);
    };
    const loader = createLoader({
      fetchFn,
      paths: { data: "/data/", imageOrigins: [] },
      sleepFn: async () => {},
    });
    const manifest = await loader.loadManifest();
    assert.equal(manifest.ok, true);
    const guarded = guardManifest(manifest.value);
    const loaded = await loader.loadDataFiles(guarded.value);
    assert.equal(loaded.ok, false);
    assert.equal(loaded.error.file, "catalog");
    assert.equal(loaded.error.status, 404);
    assert.equal(manifestRequests, 2, "initial manifest plus exactly one re-sync refetch");
  });
});
