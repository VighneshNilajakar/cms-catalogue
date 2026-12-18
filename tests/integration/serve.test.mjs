import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { get as httpGet } from "node:http";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cacheControlFor, startServer } from "../../tools/serve.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const kirana = join(repoRoot, "sites", "sunrise-kirana");
const kiranaManifest = JSON.parse(readFileSync(join(kirana, "data", "manifest.json"), "utf8"));

async function withServer(root, fn) {
  const handle = await startServer(root);
  try {
    await fn(handle);
  } finally {
    await handle.close();
  }
}

test("serve: site root is served at / with JSON MIME and manifest revalidation headers", async () => {
  await withServer(kirana, async ({ url }) => {
    const res = await fetch(`${url}data/manifest.json`, { headers: { "accept-encoding": "identity" } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
    assert.equal(res.headers.get("cache-control"), "no-cache");
    const body = JSON.parse(await res.text());
    assert.equal(body.datasetVersion, 1);
    assert.ok(res.headers.get("etag"), "ETag present for revalidation");
    assert.ok(res.headers.get("last-modified"), "Last-Modified present");

    const etag = res.headers.get("etag");
    const reval = await fetch(`${url}data/manifest.json`, { headers: { "if-none-match": etag } });
    assert.equal(reval.status, 304);
    assert.equal(await reval.text(), "");

    const config = await fetch(`${url}config/site.config.json`);
    assert.equal(config.status, 200);
    assert.equal(JSON.parse(await config.text()).paths.data, "/data/");
  });
});

test("serve: hashed data files and images get max-age=600; gzip round-trips to identical bytes", async () => {
  await withServer(kirana, async ({ url }) => {
    const catalogPath = kiranaManifest.files.catalog.path;
    const plain = await fetch(`${url}data/${catalogPath}`, { headers: { "accept-encoding": "identity" } });
    assert.equal(plain.status, 200);
    assert.equal(plain.headers.get("cache-control"), "public, max-age=600");
    assert.equal(plain.headers.get("content-encoding"), null);
    const plainBytes = Buffer.from(await plain.arrayBuffer());
    const fileBytes = readFileSync(join(kirana, "data", catalogPath));
    assert.ok(plainBytes.equals(fileBytes));

    // Raw http (fetch would transparently decompress and hide the wire size).
    const gzBytes = await new Promise((resolvePromise, rejectPromise) => {
      httpGet(`${url}data/${catalogPath}`, { headers: { "accept-encoding": "gzip" } }, (res) => {
        assert.equal(res.statusCode, 200);
        assert.equal(res.headers["content-encoding"], "gzip");
        assert.match(res.headers.vary ?? "", /Accept-Encoding/);
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => resolvePromise(Buffer.concat(chunks)));
      }).on("error", rejectPromise);
    });
    assert.ok(gzBytes.length < plainBytes.length, "gzip transfer is smaller");
    assert.ok(gunzipSync(gzBytes).equals(fileBytes), "gunzipped body is byte-identical");

    const catalog = JSON.parse(fileBytes.toString("utf8"));
    const withImage = catalog.products.find((p) => p.image);
    const imgRes = await fetch(`${url}img/${withImage.image.id}_300.webp`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get("content-type"), "image/webp");
    assert.equal(imgRes.headers.get("cache-control"), "public, max-age=600");
    assert.ok((await imgRes.arrayBuffer()).byteLength > 0);
  });
});

test("serve: cache policy helper distinguishes manifest from hashed files", () => {
  assert.equal(cacheControlFor("/data/manifest.json"), "no-cache");
  assert.equal(cacheControlFor("/data/manifest.alt.json"), "no-cache");
  assert.equal(cacheControlFor("/data/catalog.0123abcd.json"), "public, max-age=600");
  assert.equal(cacheControlFor("/img/0123456789abcdef_300.webp"), "public, max-age=600");
});

test("serve: missing paths and traversal attempts 404 without leaking files; HEAD works", async () => {
  await withServer(kirana, async ({ url }) => {
    assert.equal((await fetch(`${url}data/nope.json`)).status, 404);
    const traversal = await fetch(`${url}%2e%2e/package.json`);
    assert.equal(traversal.status, 404);
    const body = await traversal.text();
    assert.ok(!body.includes("minisearch"), "traversal must not leak repo files");
    const backslash = await fetch(`${url}data%5c..%5cpackage.json`);
    assert.equal(backslash.status, 404);

    const head = await fetch(`${url}data/manifest.json`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.ok(Number(head.headers.get("content-length")) > 0);
    assert.equal(await head.text(), "");

    const post = await fetch(`${url}data/manifest.json`, { method: "POST" });
    assert.equal(post.status, 405);
  });
});

test("serve: cmsAlt hook alternates manifests for version-change; missing alt 404s", async () => {
  const vcRoot = join(repoRoot, "fixtures", "scenarios", "version-change");
  await withServer(vcRoot, async ({ url }) => {
    const primary = await (await fetch(`${url}data/manifest.json`)).json();
    assert.equal(primary.datasetVersion, 1);
    const altRes = await fetch(`${url}data/manifest.json?cmsAlt=1`);
    assert.equal(altRes.status, 200);
    assert.equal(altRes.headers.get("cache-control"), "no-cache");
    const alt = await altRes.json();
    assert.equal(alt.datasetVersion, 2);
    // Alt snapshot files resolve under the same root.
    const altCatalog = await fetch(`${url}data/${alt.files.catalog.path}`);
    assert.equal(altCatalog.status, 200);
    // Non-1 cmsAlt values serve the primary manifest.
    const other = await (await fetch(`${url}data/manifest.json?cmsAlt=2`)).json();
    assert.equal(other.datasetVersion, 1);
  });
  await withServer(kirana, async ({ url }) => {
    assert.equal((await fetch(`${url}data/manifest.json?cmsAlt=1`)).status, 404);
  });
});

test("serve CLI: spawns, serves, and exits cleanly on SIGTERM", async () => {
  const child = spawn(process.execPath, [join(repoRoot, "tools", "serve.mjs"), kirana, "--port", "0"], { cwd: repoRoot });
  try {
    const banner = await new Promise((resolvePromise, rejectPromise) => {
      let buf = "";
      const timer = setTimeout(() => rejectPromise(new Error(`timed out waiting for server banner, got: ${buf}`)), 10000);
      child.stdout.on("data", (chunk) => {
        buf += chunk;
        if (buf.includes("serving")) {
          clearTimeout(timer);
          resolvePromise(buf);
        }
      });
      child.on("error", (e) => {
        clearTimeout(timer);
        rejectPromise(e);
      });
    });
    const match = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(banner);
    assert.ok(match, `banner carries a URL: ${banner}`);
    const res = await fetch(`http://127.0.0.1:${match[1]}/data/manifest.json`);
    assert.equal(res.status, 200);
    await res.text();
    const exited = new Promise((resolvePromise) => child.once("exit", (code, signal) => resolvePromise({ code, signal })));
    child.kill("SIGTERM");
    const { code, signal } = await exited;
    // POSIX: the SIGTERM handler closes the server and exits 0. Windows:
    // process.kill() terminates the child by signal without running the
    // handler (code null). Either way the CLI process ends on SIGTERM;
    // the programmatic close() path is asserted separately below.
    assert.ok(code === 0 || signal === "SIGTERM", `SIGTERM ends the CLI server (code=${code}, signal=${signal})`);
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
  }
});

test("serve: clean shutdown — close() resolves, port stops accepting, double close is safe", async () => {
  const handle = await startServer(kirana);
  const ok = await fetch(`${handle.url}data/manifest.json`);
  assert.equal(ok.status, 200);
  await ok.text();
  await handle.close();
  await handle.close(); // idempotent
  await assert.rejects(() => fetch(`${handle.url}data/manifest.json`));
});
