// Step 6.8: limits (Architecture.md 14.4, AC-19).
// T-LIMIT-10000: the generated s10000 dataset loads, searches and
// renders in Chromium. T-IMGDIR: a 10,000-product dataset with 10,000
// distinct images in the flat img/ directory passes the validator and
// is served correctly. Large generated trees live under build/ only
// and are never committed (14.1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  REPO,
  gotoHost,
  launchBrowser,
  startMappedServer,
  startSiteServer,
  trackPage,
  waitForCardIds,
} from "../helpers/browser.mjs";
import { expectedIds, loadExpectationSnapshot } from "../helpers/expectation.mjs";
import { canonicalBytes, hash8OfBytes, manifestStringify, sortProductsById } from "../../tools/lib/canonical.mjs";
import { buildPerfDataset, DEFAULT_LAST_SYNC_AT, derivePublishedAt } from "../../tools/gen-data.mjs";

const PERF_ROOT = path.join(REPO, "build", "perf", "s10000");
const IMGDIR_ROOT = path.join(REPO, "build", "imgdir-s10000");

function ensurePerfDataset() {
  const manifestPath = path.join(PERF_ROOT, "data", "manifest.json");
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (manifest.files?.catalog?.count === 10000) return;
  }
  const result = spawnSync(process.execPath, ["tools/gen-data.mjs", "--count", "10000", "--out", PERF_ROOT], {
    cwd: REPO,
    encoding: "utf8",
    timeout: 600000,
  });
  assert.equal(result.status, 0, `gen-data s10000 failed: ${result.stderr || result.stdout}`);
}

test("6.8 T-LIMIT-10000: s10000 loads, searches and renders", { timeout: 900000 }, async (t) => {
  const startedAt = Date.now();
  ensurePerfDataset();
  const snapshot = await loadExpectationSnapshot(PERF_ROOT);
  assert.equal(snapshot.dataset.counts.catalogue, 10000);
  const eligible = snapshot.dataset.eligible.length;
  assert.ok(eligible > 9000, `expected ~9.8k eligible, got ${eligible}`);

  const server = await startMappedServer({ dataRoot: PERF_ROOT });
  const browser = await launchBrowser();
  const context = await browser.newContext();
  const page = await context.newPage();
  const tracked = trackPage(page);
  try {
    const mountStart = Date.now();
    await gotoHost(page, server.origin);
    await page.waitForSelector(".cms-card", { timeout: 120000 });
    t.diagnostic(`s10000 mount-to-first-card: ${Date.now() - mountStart} ms (target of Phase 7 measurement, not asserted here)`);
    assert.equal(await page.locator(".cms-card").count(), 24);
    const summary = await page.locator(".cms-summary__count").textContent();
    assert.match(summary, new RegExp(`^${eligible} products?$`));

    // Search: first token of the first eligible product's name, compared
    // against runQuery over the same files.
    const first = snapshot.dataset.eligible[0];
    const token = first.nameText.split(/\s+/)[0];
    const expected = expectedIds(snapshot, { q: token }, { defaultSort: "name", locale: "en-IN" });
    assert.ok(expected.total > 0);
    await page.locator(".cms-search").fill(token);
    await waitForCardIds(page, expected.ids.slice(0, 24));

    // Category filter over a taxonomy category with products.
    const counts = expectedIds(snapshot, {}, { defaultSort: "name", locale: "en-IN" }).result.counts;
    let categoryId = null;
    for (const [id, n] of counts) {
      if (n > 0 && id !== "__other") {
        categoryId = id;
        break;
      }
    }
    assert.ok(categoryId, "a populated category exists");
    // Regression: clearing the search and changing category inside the
    // debounce window must not resurrect the cleared query (controls
    // sync used to overwrite the pending input value with the old q).
    await page.locator(".cms-search").fill("");
    await page.locator(".cms-category").selectOption(categoryId);
    const byCat = expectedIds(snapshot, { cat: categoryId }, { defaultSort: "name", locale: "en-IN" });
    await waitForCardIds(page, byCat.ids.slice(0, 24));
    assert.equal(await page.locator(".cms-search").inputValue(), "", "cleared search stays cleared");
    assert.deepEqual(tracked.pageErrors, []);
    t.diagnostic(`T-LIMIT-10000 total test-body time: ${Date.now() - startedAt} ms`);
  } finally {
    await context.close();
    await browser.close();
    await server.close();
  }
});

function buildImgdirDataset() {
  const dataset = buildPerfDataset(10000);
  const products = dataset.catalog.products.map((p, i) => ({
    ...p,
    image: { id: createHash("sha256").update(`imgdir-${i}`).digest("hex").slice(0, 16) },
  }));
  const catalog = { schemaVersion: 1, products: sortProductsById(products) };
  const stock = dataset.stock;
  const taxonomy = dataset.taxonomy;
  const files = {
    taxonomy: { path: `taxonomy.${hash8OfBytes(canonicalBytes(taxonomy))}.json` },
    catalog: {
      path: `catalog.${hash8OfBytes(canonicalBytes(catalog))}.json`,
      count: catalog.products.length,
    },
    stock: {
      path: `stock.${hash8OfBytes(canonicalBytes(stock))}.json`,
      count: Object.keys(stock.items).length,
    },
  };
  const manifest = {
    schemaVersion: 1,
    datasetVersion: 1,
    business: { id: "imgdir-s10000" },
    lastSyncAt: DEFAULT_LAST_SYNC_AT,
    publishedAt: derivePublishedAt(DEFAULT_LAST_SYNC_AT),
    currency: "INR",
    images: { base: "/img/", ext: "webp", widths: [300] },
    files,
  };
  const dataDir = path.join(IMGDIR_ROOT, "data");
  const imgDir = path.join(IMGDIR_ROOT, "img");
  const configDir = path.join(IMGDIR_ROOT, "config");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(imgDir, { recursive: true });
  mkdirSync(configDir, { recursive: true });
  writeFileSync(path.join(dataDir, files.taxonomy.path), canonicalBytes(taxonomy));
  writeFileSync(path.join(dataDir, files.catalog.path), canonicalBytes(catalog));
  writeFileSync(path.join(dataDir, files.stock.path), canonicalBytes(stock));
  writeFileSync(path.join(dataDir, "manifest.json"), manifestStringify(manifest));

  // One real generated WebP, copied to every distinct image id: the
  // validator and server exercise the flat directory of 10,000 files;
  // byte identity with a fresh encode is not what T-IMGDIR checks.
  const sourceWebp = readFileSync(path.join(PERF_ROOT, "img", "04b9fdde713349a8_300.webp"));
  const ids = new Set();
  for (const p of products) {
    ids.add(p.image.id);
    writeFileSync(path.join(imgDir, `${p.image.id}_300.webp`), sourceWebp);
  }
  writeFileSync(
    path.join(configDir, "site.config.json"),
    JSON.stringify(
      {
        schemaVersion: 1,
        paths: { data: "/data/", imageOrigins: [] },
        ui: { locale: "en-IN", defaultLang: "en", timezone: "Asia/Kolkata" },
        catalogue: { pageSize: 24, defaultSort: "name" },
        behaviour: { staleAfterHours: 36, lockPageScroll: true, updateCheckMinutes: 30 },
      },
      null,
      2,
    ) + "\n",
  );
  return { manifest, ids, sourceWebp };
}

test("6.8 T-IMGDIR: 10,000 distinct images validate and serve from the flat directory", { timeout: 900000 }, async (t) => {
  ensurePerfDataset();
  const startedAt = Date.now();
  const { ids, sourceWebp } = buildImgdirDataset();
  assert.equal(ids.size, 10000, "10,000 distinct image ids");

  const imgFiles = readdirSync(path.join(IMGDIR_ROOT, "img"));
  assert.equal(imgFiles.length, 10000, "10,000 files in the flat img/ directory");
  t.diagnostic(`imgdir dataset written in ${Date.now() - startedAt} ms`);

  const validate = spawnSync(process.execPath, ["tools/validate.mjs", IMGDIR_ROOT], {
    cwd: REPO,
    encoding: "utf8",
    timeout: 600000,
  });
  assert.equal(validate.status, 0, `validator rejected imgdir dataset:\n${validate.stdout}\n${validate.stderr}`);

  // Server: sample first/middle/last image ids over HTTP.
  const siteServer = await startSiteServer(IMGDIR_ROOT);
  try {
    const sorted = [...ids].sort();
    for (const id of [sorted[0], sorted[4999], sorted[9999]]) {
      const res = await fetch(`${siteServer.origin}/img/${id}_300.webp`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type") || "", /image\/webp/);
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.deepEqual(bytes, sourceWebp);
    }
  } finally {
    await siteServer.close();
  }

  // Browser: the catalogue mounts and card images actually decode.
  const server = await startMappedServer({ dataRoot: IMGDIR_ROOT });
  const browser = await launchBrowser();
  const context = await browser.newContext();
  const page = await context.newPage();
  const tracked = trackPage(page);
  try {
    await gotoHost(page, server.origin);
    await page.waitForSelector(".cms-card img.cms-card__image", { timeout: 120000 });
    await page.waitForFunction(
      () => {
        const img = document.querySelector(".cms-card__image");
        return img && img.complete && img.naturalWidth > 0;
      },
      null,
      { timeout: 60000 },
    );
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
    await browser.close();
    await server.close();
  }
});

test("7.G7 T-DOM-CAP: Show more stops at the card cap and the order stays correct", { timeout: 900000 }, async () => {
  ensurePerfDataset();
  const snapshot = await loadExpectationSnapshot(PERF_ROOT);
  const expected = expectedIds(snapshot, {}, { defaultSort: "name", locale: "en-IN" });
  const server = await startMappedServer({ dataRoot: PERF_ROOT });
  const browser = await launchBrowser();
  const context = await browser.newContext();
  const page = await context.newPage();
  const tracked = trackPage(page);
  try {
    await gotoHost(page, server.origin);
    await page.waitForSelector(".cms-card", { timeout: 120000 });
    for (let pages = 2; pages <= 4; pages += 1) {
      await page.locator(".cms-more__button").click();
      await page.waitForFunction((n) => document.querySelectorAll(".cms-card").length === n, pages * 24);
    }
    assert.equal(await page.locator(".cms-more__button").isVisible(), false, "no Show more at 96 cards");
    assert.equal(await page.locator(".cms-card").count(), 96);
    await waitForCardIds(page, expected.ids.slice(0, 96));
    const summary = await page.locator(".cms-summary__count").textContent();
    assert.match(summary, new RegExp(`^${expected.total} products?$`), "count still shows all matches");
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
    await browser.close();
    await server.close();
  }
});
