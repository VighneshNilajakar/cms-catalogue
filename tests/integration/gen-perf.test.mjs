import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPerfDataset, generateFromDocs, minimalConfigDoc, perfLabel } from "../../tools/gen-data.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

function tempDirs(t) {
  const base = mkdtempSync(join(tmpdir(), "cms-perf-"));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return { base, dest: join(base, "site"), staging: join(base, "staging") };
}

function genOpts(dirs, dataset, extra = {}) {
  return {
    destRoot: dirs.dest,
    stagingRoot: dirs.staging,
    taxonomy: dataset.taxonomy,
    catalog: dataset.catalog,
    stock: dataset.stock,
    imageSpecs: dataset.imageSpecs,
    businessId: dataset.businessId,
    configDoc: minimalConfigDoc(),
    ...extra,
  };
}

test("perf builder: deterministic, realistic text (14.1), schema-shaped docs", () => {
  const a = buildPerfDataset(500);
  const b = buildPerfDataset(500);
  assert.deepEqual(a.catalog, b.catalog);
  assert.deepEqual(a.stock, b.stock);
  const products = a.catalog.products;
  assert.equal(products.length, 500);
  assert.equal(new Set(products.map((p) => p.id)).size, 500);
  // Roughly 400 B raw per record (14.1 target band 300-450 B): measure the
  // compact JSON form the validator hashes.
  const total = products.reduce((sum, p) => sum + JSON.stringify(p).length, 0);
  const avg = total / products.length;
  assert.ok(avg >= 300, `average raw record size too small: ${avg.toFixed(0)} B (repetitive text would flatter measurements)`);
  // A description on most records; varied names (not one repeated string).
  const withDesc = products.filter((p) => typeof p.desc === "string" && p.desc.length > 80).length;
  assert.ok(withDesc / products.length >= 0.85, `desc on most records (got ${withDesc}/500)`);
  const distinctNames = new Set(products.map((p) => p.name)).size;
  assert.ok(distinctNames / products.length >= 0.9, `varied names (got ${distinctNames} distinct of 500)`);
  // Every category exists in the taxonomy; prices satisfy 6.14.
  const categoryIds = new Set(a.taxonomy.categories.map((c) => c.id));
  for (const p of products) assert.ok(categoryIds.has(p.category));
  for (const entry of Object.values(a.stock.items)) {
    assert.equal(Number(entry.price.toFixed(2)), entry.price);
    assert.ok(["in", "low", "avail"].includes(entry.a));
  }
});

test("T-GEN/perf: s500 generates through the staged pipeline and validates", async (t) => {
  const dirs = tempDirs(t);
  const dataset = buildPerfDataset(500);
  await generateFromDocs(genOpts(dirs, dataset));
  const check = spawnSync(process.execPath, [join(repoRoot, "tools", "validate.mjs"), dirs.dest], { cwd: repoRoot, encoding: "utf8" });
  assert.equal(check.status, 0, check.stdout + check.stderr);
  const manifest = JSON.parse(readFileSync(join(dirs.dest, "data", "manifest.json"), "utf8"));
  assert.equal(manifest.files.catalog.count, 500);
  assert.equal(manifest.business.id, "perf-s500");
});

test("T-GEN/perf: s10001 candidate is rejected with CR-05 and publishes nothing", async (t) => {
  const dirs = tempDirs(t);
  const dataset = buildPerfDataset(10001);
  await assert.rejects(
    () => generateFromDocs(genOpts(dirs, dataset)),
    (e) => {
      assert.match(e.validationOutput ?? "", /CR-05/);
      return true;
    },
  );
  // Nothing published: no manifest in the destination.
  assert.equal(existsSync(join(dirs.dest, "data", "manifest.json")), false);
  // The staged candidate itself fails the standalone validator with CR-05.
  const check = spawnSync(process.execPath, [join(repoRoot, "tools", "validate.mjs"), dirs.staging], { cwd: repoRoot, encoding: "utf8" });
  assert.equal(check.status, 1);
  assert.match(check.stdout, /CR-05/);
});

test("perf CLI: --count 500 publishes a valid site root (exit 0)", (t) => {
  const dirs = tempDirs(t);
  const dest = join(dirs.base, perfLabel(500));
  const staging = join(dirs.base, "staging-cli");
  const result = spawnSync(process.execPath, [join(repoRoot, "tools", "gen-data.mjs"), "--count", "500", "--out", dest, "--staging", staging], {
    cwd: repoRoot,
    encoding: "utf8",
    timeout: 120000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /published to/);
  const check = spawnSync(process.execPath, [join(repoRoot, "tools", "validate.mjs"), dest], { cwd: repoRoot, encoding: "utf8" });
  assert.equal(check.status, 0, check.stdout + check.stderr);
});
