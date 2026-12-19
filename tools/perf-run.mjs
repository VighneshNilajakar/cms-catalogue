#!/usr/bin/env node
// Phase 7 perf harness (Architecture.md 14.2, 14.3, 14.7; AGENTS "Performance tests").
// MEASURES and REPORTS only. Never fails on a missed budget (a miss is a finding).
// Run: node tools/perf-run.mjs  (or npm run test:perf)
// Output: build/perf/perf-runs.json (raw) + build/perf/perf-summary.json + stdout summary.
// Not in npm test / commit gate.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startMappedServer } from "../tests/helpers/browser.mjs";
import { loadExpectationSnapshot } from "../tests/helpers/expectation.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUILD_PERF = path.join(REPO, "build", "perf");
const DATASETS = [500, 5000, 10000];
const RUNS = 5;
const P4 = { name: "P4", cpuRate: 4, latency: 150, downloadKbps: 1600, uploadKbps: 750 };
const P6 = { name: "P6", cpuRate: 6, latency: 150, downloadKbps: 1600, uploadKbps: 750 };
const PROFILES = [P4, P6];

const TARGETS = {
  "catalogue gzip B": { 500: 60000, 5000: 500000, 10000: 1000000 },
  "stock gzip B": { 500: 20000, 5000: 100000, 10000: 150000 },
  "parse ms": { 500: 30, 5000: 150, 10000: 300 },
  "index ms": { 500: 150, 5000: 600, 10000: 1200 },
  "index longest task ms": { 500: 100, 5000: 100, 10000: 100 },
  "render ms": { 500: 100, 5000: 100, 10000: 100 },
  "e2e ms": { 500: 3000, 5000: 5000, 10000: 7000 },
  "cls": { 500: 0.01, 5000: 0.01, 10000: 0.01 },
  "dom cards": { 500: 100, 5000: 100, 10000: 100 },
  "search median ms": { 500: 50, 5000: 100, 10000: 150 },
  "search p95 ms": { 500: 100, 5000: 200, 10000: 300 },
  "filter median ms": { 500: 30, 5000: 60, 10000: 100 },
  "payload gzip B": { 500: 60000, 5000: 60000, 10000: 60000 },
};

function median(values) {
  const a = [...values].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}
function p90(values) {
  const a = [...values].sort((x, y) => x - y);
  if (a.length === 0) return 0;
  const idx = Math.min(a.length - 1, Math.ceil(0.9 * a.length) - 1);
  return a[idx];
}
function p95(values) {
  const a = [...values].sort((x, y) => x - y);
  if (a.length === 0) return 0;
  const idx = Math.min(a.length - 1, Math.ceil(0.95 * a.length) - 1);
  return a[idx];
}
function round(n) {
  return Math.round(n * 100) / 100;
}

function ensureDataset(count) {
  const root = path.join(BUILD_PERF, `s${count}`);
  const manifest = path.join(root, "data", "manifest.json");
  if (existsSync(manifest)) {
    const m = JSON.parse(readFileSync(manifest, "utf8"));
    if (m.files?.catalog?.count === count) return root;
  }
  console.error(`generating perf dataset s${count}...`);
  const r = spawnSync(process.execPath, ["tools/gen-data.mjs", "--count", String(count), "--out", root], {
    cwd: REPO,
    encoding: "utf8",
    timeout: 900000,
  });
  if (r.status !== 0) throw new Error(`gen-data s${count} failed: ${r.stderr || r.stdout}`);
  return root;
}

async function applyThrottling(page, profile) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: profile.latency,
    downloadThroughput: (profile.downloadKbps * 1024) / 8,
    uploadThroughput: (profile.uploadKbps * 1024) / 8,
    connectionType: "cellular4g",
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpuRate });
  return cdp;
}

function collectEncodedLengths(cdp) {
  const byUrl = new Map();
  cdp.on("Network.loadingFinished", (e) => {
    byUrl.set(e.requestId, e.encodedDataLength);
  });
  const byRequest = new Map();
  cdp.on("Network.requestWillBeSent", (e) => {
    byRequest.set(e.requestId, e.request.url);
  });
  return () => {
    const out = [];
    for (const [id, url] of byRequest) {
      const len = byUrl.get(id);
      if (typeof len === "number") out.push({ url, encodedDataLength: len });
    }
    return out;
  };
}

async function measureMount(browser, origin, profile) {
  const context = await browser.newContext({ viewport: { width: 360, height: 640 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__perf = { longTasks: [], cls: 0, clsEntries: 0 };
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          window.__perf.longTasks.push({ startTime: e.startTime, duration: e.duration, name: e.name });
        }
      }).observe({ type: "longtask", buffered: true });
    } catch {}
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) { window.__perf.cls += e.value; window.__perf.clsEntries += 1; }
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch {}
  });
  const cdp = await applyThrottling(page, profile);
  const getSizes = collectEncodedLengths(cdp);
  const url = `${origin}/tests/browser/host.html`;
  await page.goto(url, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__cmsSettled === true, null, { timeout: 120000 });
  // wait for first card or error
  await page.waitForFunction(() => {
    return document.querySelector(".cms-card") || document.querySelector(".cms-error") || document.querySelector(".cms-summary__empty");
  }, null, { timeout: 120000 });
  // let layout settle briefly for CLS
  await page.waitForTimeout(300);
  const data = await page.evaluate(() => {
    const marks = {};
    for (const e of performance.getEntriesByType("mark")) {
      if (e.name.startsWith("cms:")) marks[e.name] = e.startTime;
    }
    const cards = document.querySelectorAll(".cms-card").length;
    const err = document.querySelector(".cms-error");
    return { marks, cards, hasError: !!err, longTasks: window.__perf.longTasks, cls: window.__perf.cls, clsEntries: window.__perf.clsEntries };
  });
  const sizes = getSizes();
  await context.close();
  return { data, sizes };
}

function marksToIntervals(marks) {
  const m = (name) => (typeof marks[name] === "number" ? marks[name] : null);
  const diff = (a, b) => (a != null && b != null ? b - a : null);
  return {
    parseMs: diff(m("cms:data-fetched"), m("cms:parsed")),
    indexMs: diff(m("cms:parsed"), m("cms:index-ready")),
    renderMs: diff(m("cms:index-ready"), m("cms:first-render")),
    e2eMs: diff(m("cms:mount-start"), m("cms:first-render")),
  };
}

function sizeFor(sizes, predicate) {
  const match = sizes.filter((s) => predicate(s.url));
  if (match.length === 0) return null;
  return match.reduce((sum, s) => sum + s.encodedDataLength, 0);
}

async function runMountCase(browser, origin, profile, count) {
  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    const { data, sizes } = await measureMount(browser, origin, profile);
    const intervals = marksToIntervals(data.marks);
    const longestTask = data.longTasks.reduce((max, t) => Math.max(max, t.duration), 0);
    // index window longest task: tasks overlapping parsed->index-ready
    const parsed = data.marks["cms:parsed"];
    const indexReady = data.marks["cms:index-ready"];
    let indexLongest = 0;
    if (typeof parsed === "number" && typeof indexReady === "number") {
      for (const t of data.longTasks) {
        const end = t.startTime + t.duration;
        if (end >= parsed && t.startTime <= indexReady) indexLongest = Math.max(indexLongest, t.duration);
      }
    }
    runs.push({
      run: i + 1,
      marks: data.marks,
      ...intervals,
      longestTaskMs: longestTask,
      indexLongestTaskMs: indexLongest,
      cls: data.cls,
      cards: data.cards,
      hasError: data.hasError,
      catalogueBytes: sizeFor(sizes, (u) => /\/data\/catalog\.[^/]+\.json$/.test(u)),
      stockBytes: sizeFor(sizes, (u) => /\/data\/stock\.[^/]+\.json$/.test(u)),
      manifestBytes: sizeFor(sizes, (u) => /\/data\/manifest\.json$/.test(u)),
      taxonomyBytes: sizeFor(sizes, (u) => /\/data\/taxonomy\.[^/]+\.json$/.test(u)),
    });
    console.error(`  ${profile.name} s${count} run ${i + 1}/${RUNS}: e2e=${round(intervals.e2eMs ?? -1)}ms parse=${round(intervals.parseMs ?? -1)}ms index=${round(intervals.indexMs ?? -1)}ms cards=${data.cards}${data.hasError ? " ERROR" : ""}`);
  }
  return runs;
}

function summariseMountRuns(runs) {
  const pick = (k) => runs.map((r) => r[k]).filter((v) => typeof v === "number" && Number.isFinite(v));
  return {
    parseMs: { median: round(median(pick("parseMs"))), p90: round(p90(pick("parseMs"))), raw: pick("parseMs").map(round) },
    indexMs: { median: round(median(pick("indexMs"))), p90: round(p90(pick("indexMs"))), raw: pick("indexMs").map(round) },
    indexLongestTaskMs: { median: round(median(pick("indexLongestTaskMs"))), p90: round(p90(pick("indexLongestTaskMs"))), raw: pick("indexLongestTaskMs").map(round) },
    renderMs: { median: round(median(pick("renderMs"))), p90: round(p90(pick("renderMs"))), raw: pick("renderMs").map(round) },
    e2eMs: { median: round(median(pick("e2eMs"))), p90: round(p90(pick("e2eMs"))), raw: pick("e2eMs").map(round) },
    cls: { median: round(median(pick("cls"))), p90: round(p90(pick("cls"))), raw: pick("cls").map(round) },
    cards: { median: round(median(pick("cards"))), p90: round(p90(pick("cards"))), raw: pick("cards").map(round) },
    catalogueBytes: { median: round(median(pick("catalogueBytes"))), raw: pick("catalogueBytes").map(round) },
    stockBytes: { median: round(median(pick("stockBytes"))), raw: pick("stockBytes").map(round) },
  };
}


async function runSearchFilterBenchmark(browser, origin, count) {
  // 14.3 / T-PERF-SEARCH / T-PERF-FILTER: in-page benchmark imports core modules
  // against the generated dataset. 20 queries, 12 changes, 5 runs.
  const context = await browser.newContext({ viewport: { width: 360, height: 640 } });
  const page = await context.newPage();
  // No throttling stated for the in-page benchmark (14.3 lists the queries/changes/runs);
  // we run it unthrottled on the same Chromium and record that.
  const host = origin + '/tests/browser/host.html';
  // We need the page on same origin to import /cms/src/core/* modules.
  await page.goto(host, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__cmsSettled === true, null, { timeout: 120000 });
  // Read manifest to know data file paths, then benchmark in page.
  const result = await page.evaluate(async ({ count }) => {
    const manifest = await (await fetch('/data/manifest.json', { cache: 'no-cache' })).json();
    const [tax, cat, stock] = await Promise.all([
      fetch('/data/' + manifest.files.taxonomy.path).then(r => r.json()),
      fetch('/data/' + manifest.files.catalog.path).then(r => r.json()),
      fetch('/data/' + manifest.files.stock.path).then(r => r.json()),
    ]);
    const { guardManifest, guardTaxonomy, guardCatalogue, guardStock } = await import('/cms/src/core/guards.js');
    const { buildDataset } = await import('/cms/src/core/dataset.js');
    const { buildIndex } = await import('/cms/src/core/search.js');
    const { runQuery } = await import('/cms/src/core/query.js');
    const mg = guardManifest(manifest);
    const tg = guardTaxonomy(tax);
    const cg = guardCatalogue(cat);
    const sg = guardStock(stock);
    const dataset = buildDataset({ manifest: mg.value, taxonomy: tg.value, products: cg.products, stockItems: sg.items, lang: 'en', defaultLang: 'en' });
    const indexed = dataset.eligible.map((product) => ({
      ...product,
      categoryText: [dataset.categoryName(product.categoryId), product.parentId ? dataset.categoryName(product.parentId) : ''].filter(Boolean).join(' '),
    }));
    const index = await buildIndex(indexed, { locale: 'en-IN' });
    const snapshot = { dataset, index };
    const opts = { defaultSort: 'name', locale: 'en-IN' };
    // 20 queries (1,2,3 tokens, accent, apostrophe, prefix, no-match cases) per 14.3.
    const queries = [
      'rice','tea','oil','sugar','soap','milk','dal','biscuit',
      'basmati rice','masala tea','coconut oil','green tea',
      'organic brown rice','herbal green tea pack',
      'cafe','café',"meena's",'atta','no-match-zzzz','xxxxx',
    ];
    // 12 category/availability/sort changes per 14.3.
    const topCats = (dataset.taxonomy?.topLevel ?? dataset.categories?.topLevel ?? []).slice(0, 4);
    // derive category ids from snapshot
    const catIds = [];
    for (const p of dataset.eligible) { if (p.categoryId && !catIds.includes(p.categoryId)) catIds.push(p.categoryId); if (catIds.length >= 4) break; }
    const changes = [
      { ui: { cat: catIds[0] || null, av: null, sort: null } },
      { ui: { cat: catIds[1] || null, av: null, sort: null } },
      { ui: { cat: null, av: new Set(['in-stock']), sort: null } },
      { ui: { cat: null, av: new Set(['out-of-stock']), sort: null } },
      { ui: { cat: null, av: new Set(['available-to-order']), sort: null } },
      { ui: { cat: null, av: null, sort: 'name-asc' } },
      { ui: { cat: null, av: null, sort: 'price-asc' } },
      { ui: { cat: null, av: null, sort: 'price-desc' } },
      { ui: { cat: catIds[0] || null, av: new Set(['in-stock']), sort: 'price-asc' } },
      { ui: { cat: catIds[2] || null, av: null, sort: 'name-asc' } },
      { ui: { cat: catIds[3] || null, av: new Set(['in-stock','low-stock']), sort: null } },
      { ui: { cat: null, av: null, sort: null } },
    ];
    function time(fn) {
      const t0 = performance.now();
      const r = fn();
      const t1 = performance.now();
      return { ms: t1 - t0, count: r.ordered.length, total: r.total };
    }
    const runs = [];
    for (let run = 0; run < 5; run++) {
      const search = [];
      for (const q of queries) search.push({ q, ...time(() => runQuery(snapshot, { q, cat: null, av: null, sort: null }, opts)) });
      const filter = [];
      for (let i = 0; i < changes.length; i++) filter.push({ i, ...time(() => runQuery(snapshot, { q: '', ...changes[i].ui }, opts)) });
      runs.push({ run: run + 1, search, filter });
    }
    return { queries: queries.length, changes: changes.length, runs, eligible: dataset.eligible.length };
  }, { count });
  await context.close();
  return result;
}

function summariseBenchmark(bench) {
  // median and p95 per query across runs, then overall median of medians / p95.
  const searchByQ = new Map();
  const filterByI = new Map();
  for (const run of bench.runs) {
    for (const s of run.search) {
      const arr = searchByQ.get(s.q) || [];
      arr.push(s.ms);
      searchByQ.set(s.q, arr);
    }
    for (const f of run.filter) {
      const arr = filterByI.get(f.i) || [];
      arr.push(f.ms);
      filterByI.set(f.i, arr);
    }
  }
  const perQueryMedian = [...searchByQ.values()].map((a) => median(a));
  const perQueryP95 = [...searchByQ.values()].map((a) => p95(a));
  const perFilterMedian = [...filterByI.values()].map((a) => median(a));
  return {
    search: {
      medianMs: round(median(perQueryMedian)),
      p95Ms: round(p95(perQueryP95)),
      perQueryMedianMs: perQueryMedian.map(round),
      rawRuns: bench.runs.map((r) => r.search.map((s) => round(s.ms))),
    },
    filter: {
      medianMs: round(median(perFilterMedian)),
      p90Ms: round(p90(perFilterMedian)),
      perChangeMedianMs: perFilterMedian.map(round),
      rawRuns: bench.runs.map((r) => r.filter.map((f) => round(f.ms))),
    },
  };
}





function walkFiles(dir) {
  let out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

function payloadSizes() {
  const dist = path.join(REPO, 'cms', 'dist');
  const files = walkFiles(dist).sort();
  const rows = files.map((f) => {
    const raw = readFileSync(f);
    const gz = gzipSync(raw);
    return { file: path.relative(dist, f).split(String.fromCharCode(92)).join('/'), raw: raw.length, gzip: gz.length };
  });
  const totalRaw = rows.reduce((s, r) => s + r.raw, 0);
  const totalGzip = rows.reduce((s, r) => s + r.gzip, 0);
  return { files: rows, totalRaw, totalGzip };
}

async function main() {
  mkdirSync(BUILD_PERF, { recursive: true });
  const machine = {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpus: (await import('node:os')).cpus()?.[0]?.model ?? null,
    cpuCount: (await import('node:os')).cpus()?.length ?? null,
    memTotal: (await import('node:os')).totalmem?.() ?? null,
  };
  const browser = await chromium.launch({ headless: true });
  const version = browser.version();
  machine.chromium = version;
  console.error('Chromium ' + version);

  const payload = payloadSizes();
  console.error('CMS dist payload gzip total: ' + payload.totalGzip + ' B (raw ' + payload.totalRaw + ' B)');

  const results = { generatedAt: new Date().toISOString(), machine, profiles: { P4, P6 }, runsPerCase: RUNS, datasets: {}, benchmarks: {}, payload };

  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const counts = onlyArg ? onlyArg.slice('--only='.length).split(',').map((n) => Number(n.trim())).filter(Boolean) : DATASETS;
  for (const count of counts) {
    const root = ensureDataset(count);
    const server = await startMappedServer({ dataRoot: root });
    try {
      results.datasets[count] = { mount: {} };
      for (const profile of PROFILES) {
        console.error(`measuring s${count} ${profile.name}...`);
        const runs = await runMountCase(browser, server.origin, profile, count);
        results.datasets[count].mount[profile.name] = { runs, summary: summariseMountRuns(runs) };
      }
      console.error(`benchmarking s${count}...`);
      const bench = await runSearchFilterBenchmark(browser, server.origin, count);
      results.benchmarks[count] = { ...bench, summary: summariseBenchmark(bench) };
    } finally {
      await server.close();
    }
  }

  await browser.close();

  // Derived verdicts (reported, never pass/fail the script).
  const verdicts = [];
  function verdict(metric, count, actual, target, note) {
    const pass = actual <= target;
    verdicts.push({ metric, count, actual: round(actual), target, pass, note: note || '' });
    return pass;
  }
  for (const count of DATASETS) {
    const p4 = results.datasets[count].mount.P4.summary;
    const p6 = results.datasets[count].mount.P6.summary;
    verdict('catalogue gzip B', count, p4.catalogueBytes.median, TARGETS['catalogue gzip B'][count], 'P4 transfer');
    verdict('stock gzip B', count, p4.stockBytes.median, TARGETS['stock gzip B'][count], 'P4 transfer');
    verdict('parse ms (P4)', count, p4.parseMs.median, TARGETS['parse ms'][count]);
    verdict('parse ms (P6 <=1.5x)', count, p6.parseMs.median, TARGETS['parse ms'][count] * 1.5);
    verdict('index ms (P4)', count, p4.indexMs.median, TARGETS['index ms'][count]);
    verdict('index longest task ms (P4)', count, p4.indexLongestTaskMs.median, TARGETS['index longest task ms'][count]);
    verdict('index ms (P6 <=1.5x)', count, p6.indexMs.median, TARGETS['index ms'][count] * 1.5);
    verdict('render ms (P4)', count, p4.renderMs.median, TARGETS['render ms'][count]);
    verdict('render ms (P6 <=1.5x)', count, p6.renderMs.median, TARGETS['render ms'][count] * 1.5);
    verdict('e2e ms (P4)', count, p4.e2eMs.median, TARGETS['e2e ms'][count]);
    verdict('e2e ms (P6 <=1.5x)', count, p6.e2eMs.median, TARGETS['e2e ms'][count] * 1.5);
    verdict('cls (P4)', count, p4.cls.median, TARGETS['cls'][count]);
    verdict('dom cards (P4)', count, p4.cards.median, TARGETS['dom cards'][count]);
    const b = results.benchmarks[count].summary;
    verdict('search median ms', count, b.search.medianMs, TARGETS['search median ms'][count], 'in-page benchmark');
    verdict('search p95 ms', count, b.search.p95Ms, TARGETS['search p95 ms'][count], 'in-page benchmark');
    verdict('filter median ms', count, b.filter.medianMs, TARGETS['filter median ms'][count], 'in-page benchmark');
  }
  verdict('payload gzip B', 'all', payload.totalGzip, 60000, 'cms/dist total (target 60k, hard 80k)');
  results.verdicts = verdicts;
  results.targets = TARGETS;

  writeFileSync(path.join(BUILD_PERF, 'perf-runs.json'), JSON.stringify(results, null, 2));
  const summary = { generatedAt: results.generatedAt, machine, payload: { totalRaw: payload.totalRaw, totalGzip: payload.totalGzip }, verdicts };
  writeFileSync(path.join(BUILD_PERF, 'perf-summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  console.error('Wrote build/perf/perf-runs.json and perf-summary.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
