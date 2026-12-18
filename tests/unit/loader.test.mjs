import { test } from "node:test";
import assert from "node:assert/strict";
import * as loaderModule from "../../cms/src/core/loader.js";
import { createLoader } from "../../cms/src/core/loader.js";

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  };
}

function recordingFetch(handler) {
  const calls = [];
  const fetchFn = async (url, options) => {
    calls.push({ url, options });
    return handler(url, options, calls.length);
  };
  fetchFn.calls = calls;
  return fetchFn;
}

const noSleep = async () => {};
const PATHS = { data: "/data/", imageOrigins: [] };

test("4.2: createLoader exposes exactly the 5.4 loader interface plus loadDataFiles", () => {
  assert.deepEqual(Object.keys(loaderModule), ["createLoader"]);
  const loader = createLoader({ fetchFn: async () => response(200, {}), paths: PATHS, sleepFn: noSleep });
  assert.deepEqual(Object.keys(loader).sort(), [
    "loadConfig",
    "loadDataFile",
    "loadDataFiles",
    "loadJson",
    "loadManifest",
    "loadStrings",
  ]);
});

test("T-LOAD: success parses JSON; manifest is no-cache, others are not", async () => {
  const fetchFn = recordingFetch(async () => response(200, { a: 1 }));
  const loader = createLoader({ fetchFn, paths: PATHS, sleepFn: noSleep });
  assert.deepEqual(await loader.loadJson("/x.json"), { ok: true, value: { a: 1 } });
  assert.equal(fetchFn.calls[0].options.cache, undefined);
  assert.deepEqual(await loader.loadManifest(), { ok: true, value: { a: 1 } });
  assert.equal(fetchFn.calls[1].url, "/data/manifest.json");
  assert.equal(fetchFn.calls[1].options.cache, "no-cache");
  assert.deepEqual(await loader.loadDataFile("catalog.12345678.json"), { ok: true, value: { a: 1 } });
  assert.equal(fetchFn.calls[2].url, "/data/catalog.12345678.json");
  // Data files never accept path-bearing input from anywhere.
  const bad = await loader.loadDataFile("../secret.json");
  assert.equal(bad.ok, false);
  assert.equal(fetchFn.calls.length, 3);
});

test("T-LOAD: bad JSON is PARSE and is not retried; 404 keeps its status and is not retried", async () => {
  const fetchFn = recordingFetch(async (url) =>
    url.includes("bad") ? response(200, "not json{") : response(404, "nope"),
  );
  const loader = createLoader({ fetchFn, paths: PATHS, sleepFn: noSleep, retryDelayMs: 1 });
  const parse = await loader.loadJson("/bad.json");
  assert.equal(parse.ok, false);
  assert.equal(parse.error.code, "PARSE");
  const missing = await loader.loadJson("/missing.json");
  assert.deepEqual(
    { ok: missing.ok, code: missing.error.code, status: missing.error.status },
    { ok: false, code: "FETCH", status: 404 },
  );
  assert.equal(fetchFn.calls.length, 2);
});

test("T-LOAD: HTTP 500 then 200 succeeds after one retry; persistent 500 fails FETCH/500", async () => {
  let n = 0;
  const fetchFn = recordingFetch(async () => {
    n += 1;
    return n === 1 ? response(503, "x") : response(200, { ok: 1 });
  });
  const delays = [];
  const loader = createLoader({
    fetchFn,
    paths: PATHS,
    retryDelayMs: 7,
    sleepFn: async (ms) => {
      delays.push(ms);
    },
  });
  assert.deepEqual(await loader.loadJson("/flaky.json"), { ok: true, value: { ok: 1 } });
  assert.deepEqual(delays, [7]);

  const always500 = recordingFetch(async () => response(500, "x"));
  const loader2 = createLoader({ fetchFn: always500, paths: PATHS, sleepFn: noSleep });
  const failed = await loader2.loadJson("/down.json");
  assert.equal(failed.ok, false);
  assert.equal(failed.error.status, 500);
  assert.equal(always500.calls.length, 2);
});

test("T-LOAD: network error retries once; timeout aborts the attempt and retries", async () => {
  let n = 0;
  const flakyNet = recordingFetch(async () => {
    n += 1;
    if (n === 1) throw new Error("socket gone");
    return response(200, { ok: 2 });
  });
  const loader = createLoader({ fetchFn: flakyNet, paths: PATHS, sleepFn: noSleep });
  assert.deepEqual(await loader.loadJson("/net.json"), { ok: true, value: { ok: 2 } });

  const hanging = recordingFetch(
    (url, options) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(response(200, { late: true })), 200);
        options.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      }),
  );
  const slow = createLoader({
    fetchFn: hanging,
    paths: PATHS,
    sleepFn: noSleep,
    timeoutMs: 10,
    retryDelayMs: 1,
  });
  const timed = await slow.loadJson("/slow.json");
  assert.equal(timed.ok, false);
  assert.equal(timed.error.code, "TIMEOUT");
  assert.equal(hanging.calls.length, 2);
});

test("T-LOAD: a pre-aborted instance signal makes no request", async () => {
  const fetchFn = recordingFetch(async () => response(200, {}));
  const controller = new AbortController();
  controller.abort();
  const loader = createLoader({ fetchFn, signal: controller.signal, paths: PATHS, sleepFn: noSleep });
  const res = await loader.loadJson("/never.json");
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "ABORT");
  assert.equal(fetchFn.calls.length, 0);
});

const MANIFEST_V1 = {
  schemaVersion: 1,
  datasetVersion: 1,
  currency: "INR",
  files: {
    taxonomy: { path: "taxonomy.11111111.json" },
    catalog: { path: "catalog.11111111.json", count: 1 },
    stock: { path: "stock.11111111.json", count: 1 },
  },
  images: { base: "/img/", ext: "webp", widths: [300] },
};
const MANIFEST_V2 = {
  ...MANIFEST_V1,
  datasetVersion: 2,
  files: {
    taxonomy: { path: "taxonomy.22222222.json" },
    catalog: { path: "catalog.22222222.json", count: 1 },
    stock: { path: "stock.22222222.json", count: 1 },
  },
};

test("T-RESYNC: a 404 refetches the manifest once and restarts with the new manifest only", async () => {
  const bodies = {
    "/data/taxonomy.22222222.json": { categories: [] },
    "/data/catalog.22222222.json": { products: [] },
    "/data/stock.22222222.json": { items: {} },
  };
  let manifestCalls = 0;
  const fetchFn = recordingFetch(async (url) => {
    if (url === "/data/manifest.json") {
      manifestCalls += 1;
      return response(200, MANIFEST_V2);
    }
    if (url in bodies) return response(200, bodies[url]);
    return response(404, "gone");
  });
  const loader = createLoader({ fetchFn, paths: PATHS, sleepFn: noSleep });
  const res = await loader.loadDataFiles(MANIFEST_V1);
  assert.equal(res.ok, true);
  assert.equal(res.value.resynced, true);
  assert.equal(res.value.manifest.datasetVersion, 2);
  assert.deepEqual(res.value.catalog, { products: [] });
  assert.equal(manifestCalls, 1);
  // No v1 file was mixed into the v2 result: every data URL used after the
  // restart carries the v2 names.
  const urls = fetchFn.calls.map((c) => c.url);
  assert.ok(urls.includes("/data/catalog.11111111.json"));
  assert.ok(urls.slice(urls.indexOf("/data/manifest.json")).every((u) => !u.includes("11111111")));
});

test("T-RESYNC: unchanged datasetVersion after refetch fails with the original 404, no loop", async () => {
  let manifestCalls = 0;
  const fetchFn = recordingFetch(async (url) => {
    if (url === "/data/manifest.json") {
      manifestCalls += 1;
      return response(200, MANIFEST_V1);
    }
    return response(404, "gone");
  });
  const loader = createLoader({ fetchFn, paths: PATHS, sleepFn: noSleep });
  const res = await loader.loadDataFiles(MANIFEST_V1);
  assert.equal(res.ok, false);
  assert.equal(res.error.status, 404);
  assert.equal(res.error.file, "taxonomy");
  assert.equal(manifestCalls, 1);
  assert.ok(fetchFn.calls.length <= 5, `bounded requests, got ${fetchFn.calls.length}`);
});

test("T-RESYNC: a non-404 failure never refetches the manifest", async () => {
  const fetchFn = recordingFetch(async () => response(500, "x"));
  const loader = createLoader({ fetchFn, paths: PATHS, sleepFn: noSleep });
  const res = await loader.loadDataFiles(MANIFEST_V1);
  assert.equal(res.ok, false);
  assert.equal(res.error.status, 500);
  assert.ok(!fetchFn.calls.some((c) => c.url.endsWith("manifest.json")));
});

test("T-LOAD: the three data files are requested in parallel and all are required", async () => {
  const started = [];
  const fetchFn = recordingFetch(async (url) => {
    started.push(url);
    await new Promise((r) => setTimeout(r, 5));
    if (url.includes("stock")) return response(200, "bad json{");
    return response(200, {});
  });
  const loader = createLoader({ fetchFn, paths: PATHS, sleepFn: noSleep });
  const res = await loader.loadDataFiles(MANIFEST_V1);
  assert.equal(res.ok, false);
  assert.equal(res.error.file, "stock");
  assert.equal(res.error.code, "PARSE");
  assert.deepEqual(started.sort(), [
    "/data/catalog.11111111.json",
    "/data/stock.11111111.json",
    "/data/taxonomy.11111111.json",
  ]);
});
