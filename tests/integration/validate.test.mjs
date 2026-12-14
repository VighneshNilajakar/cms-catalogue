import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalBytes, manifestStringify, hash8OfBytes } from "../../tools/lib/canonical.mjs";
import { checkCrossFileRules } from "../../tools/lib/crossfile.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const readJson = (rel) => JSON.parse(readFileSync(join(repoRoot, rel), "utf8"));
const clone = (v) => JSON.parse(JSON.stringify(v));
const SNAP = "fixtures/contract/valid/snapshot";

function baseContext() {
  const manifest = readJson(`${SNAP}/data/manifest.json`);
  const docs = {
    taxonomy: readJson(`${SNAP}/data/${manifest.files.taxonomy.path}`),
    catalog: readJson(`${SNAP}/data/${manifest.files.catalog.path}`),
    stock: readJson(`${SNAP}/data/${manifest.files.stock.path}`),
  };
  const fileBytes = new Map();
  for (const kind of ["taxonomy", "catalog", "stock"]) {
    fileBytes.set(manifest.files[kind].path, canonicalBytes(docs[kind]));
  }
  const imgFiles = new Set(readdirSync(join(repoRoot, SNAP, "img")));
  return {
    manifest: clone(manifest),
    ...clone(docs),
    fileBytes,
    imageExists: (name) => imgFiles.has(name),
  };
}

// Replace a document and re-point the manifest at its new hashed file name so
// CR-01 stays satisfied and only the intended rule can fire.
function swapDoc(ctx, kind, doc) {
  const bytes = canonicalBytes(doc);
  const path = `${kind}.${hash8OfBytes(bytes)}.json`;
  ctx.fileBytes.delete(ctx.manifest.files[kind].path);
  ctx.manifest.files[kind].path = path;
  ctx.fileBytes.set(path, bytes);
  ctx[kind] = doc;
  return ctx;
}

function assertRule(issues, rule, severity = "error") {
  const found = issues.filter((i) => i.rule === rule && i.severity === severity);
  assert.ok(found.length > 0, `expected ${severity} ${rule}, got ${JSON.stringify(issues)}`);
  return found;
}
const errorsOnly = (issues) => issues.filter((i) => i.severity === "error");

test("valid snapshot passes every cross-file rule", () => {
  assert.deepEqual(checkCrossFileRules(baseContext()), []);
});

test("CR-01: file content hash does not match its hashed name", () => {
  const ctx = baseContext();
  const mutated = readJson("fixtures/contract/invalid/cr-01-taxonomy-content-mismatch.json");
  ctx.fileBytes.set(ctx.manifest.files.taxonomy.path, canonicalBytes(mutated));
  assertRule(checkCrossFileRules(ctx), "CR-01");
});

test("CR-02: manifest count does not match actual products", () => {
  const ctx = baseContext();
  ctx.manifest = readJson("fixtures/contract/invalid/cr-02-manifest-count-mismatch.json");
  assertRule(checkCrossFileRules(ctx), "CR-02");
  assert.deepEqual(errorsOnly(checkCrossFileRules(ctx)).map((i) => i.rule), ["CR-02"]);
});

test("CR-03: document schemaVersion differs from manifest", () => {
  const ctx = swapDoc(baseContext(), "taxonomy", readJson("fixtures/contract/invalid/cr-03-taxonomy-wrong-version.json"));
  assertRule(checkCrossFileRules(ctx), "CR-03");
});

test("CR-04: duplicate product id", () => {
  const ctx = baseContext();
  swapDoc(ctx, "catalog", readJson("fixtures/contract/invalid/cr-04-catalog-duplicate-id.json"));
  const stock = clone(ctx.stock);
  delete stock.items.p_0003;
  swapDoc(ctx, "stock", stock);
  ctx.manifest.files.stock.count = 2;
  const issues = checkCrossFileRules(ctx);
  assertRule(issues, "CR-04");
  assert.deepEqual(errorsOnly(issues).map((i) => i.rule), ["CR-04"]);
});

test("CR-05: 10,001-product catalogue (generated on demand)", () => {
  const ctx = baseContext();
  const products = Array.from({ length: 10001 }, (_, i) => ({
    id: `p_${String(i + 1).padStart(4, "0")}`,
    name: `Generated product ${i + 1}`,
  }));
  swapDoc(ctx, "catalog", { schemaVersion: 1, products });
  ctx.manifest.files.catalog.count = 10001;
  const issues = checkCrossFileRules(ctx);
  assertRule(issues, "CR-05");
});

test("CR-06: product category not in taxonomy", () => {
  const ctx = swapDoc(baseContext(), "catalog", readJson("fixtures/contract/invalid/cr-06-catalog-unknown-category.json"));
  const issues = checkCrossFileRules(ctx);
  assertRule(issues, "CR-06");
  assert.deepEqual(errorsOnly(issues).map((i) => i.rule), ["CR-06"]);
});

test("CR-07: duplicate taxonomy id and non-top-level parent", () => {
  const dup = swapDoc(baseContext(), "taxonomy", readJson("fixtures/contract/invalid/cr-07-taxonomy-duplicate-id.json"));
  assertRule(checkCrossFileRules(dup), "CR-07");
  const badParent = swapDoc(baseContext(), "taxonomy", readJson("fixtures/contract/invalid/cr-07-taxonomy-bad-parent.json"));
  assertRule(checkCrossFileRules(badParent), "CR-07");
});

test("CR-08: undeclared attribute is a warning, not an error", () => {
  const ctx = swapDoc(baseContext(), "catalog", readJson("fixtures/contract/invalid/cr-08-catalog-undeclared-attr.json"));
  const issues = checkCrossFileRules(ctx);
  assertRule(issues, "CR-08", "warning");
  assert.deepEqual(errorsOnly(issues), []);
});

test("CR-09: orphan stock record", () => {
  const ctx = baseContext();
  swapDoc(ctx, "stock", readJson("fixtures/contract/invalid/cr-09-stock-orphan.json"));
  ctx.manifest.files.stock.count = 4;
  const issues = checkCrossFileRules(ctx);
  assertRule(issues, "CR-09");
  assert.deepEqual(errorsOnly(issues).map((i) => i.rule), ["CR-09"]);
});

test("CR-10: referenced image file missing at manifest widths", () => {
  const ctx = swapDoc(baseContext(), "catalog", readJson("fixtures/contract/invalid/cr-10-catalog-unknown-image.json"));
  const issues = checkCrossFileRules(ctx);
  const found = assertRule(issues, "CR-10");
  assert.equal(found.length, 2); // one per width (160, 320)
});

test("CR-11: three-decimal price (fixture from step 1.4)", () => {
  const ctx = swapDoc(baseContext(), "stock", readJson("fixtures/contract/invalid/stock-three-decimal-price.json"));
  ctx.manifest.files.stock.count = 1;
  const issues = checkCrossFileRules(ctx);
  assertRule(issues, "CR-11");
});

test("CR-12: attribute value contradicts declared type (warning)", () => {
  const ctx = swapDoc(baseContext(), "catalog", readJson("fixtures/contract/invalid/cr-12-catalog-attr-wrong-type.json"));
  const issues = checkCrossFileRules(ctx);
  assertRule(issues, "CR-12", "warning");
  assert.deepEqual(errorsOnly(issues), []);
});

test("CR-13: impossible calendar timestamp and published-before-sync", () => {
  const ctxA = baseContext();
  const badTs = readJson("fixtures/contract/invalid/manifest-bad-timestamp.json");
  ctxA.manifest = { ...badTs, files: clone(ctxA.manifest.files) };
  assertRule(checkCrossFileRules(ctxA), "CR-13");

  const ctxB = baseContext();
  ctxB.manifest = readJson("fixtures/contract/invalid/cr-13-manifest-published-before-sync.json");
  assertRule(checkCrossFileRules(ctxB), "CR-13");
});

// ---- CLI integration (tools/validate.mjs on temp snapshots) ----

function runCli(dir) {
  return spawnSync(process.execPath, [join(repoRoot, "tools/validate.mjs"), dir], {
    cwd: repoRoot,
    encoding: "utf8",
  });
}

function tempSnapshot(t) {
  const dir = mkdtempSync(join(tmpdir(), "cms-validate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const snapDir = join(dir, "site");
  cpSync(join(repoRoot, SNAP), snapDir, { recursive: true });
  return snapDir;
}

function rewriteDoc(snapDir, kind, doc) {
  const manifestPath = join(snapDir, "data", "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const bytes = canonicalBytes(doc);
  const name = `${kind}.${hash8OfBytes(bytes)}.json`;
  rmSync(join(snapDir, "data", manifest.files[kind].path));
  writeFileSync(join(snapDir, "data", name), bytes);
  manifest.files[kind].path = name;
  if (kind === "catalog") manifest.files.catalog.count = doc.products.length;
  if (kind === "stock") manifest.files.stock.count = Object.keys(doc.items).length;
  writeFileSync(manifestPath, manifestStringify(manifest));
  return manifest;
}

test("CLI: valid snapshot exits 0", () => {
  const result = runCli(join(repoRoot, SNAP));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /validate: OK/);
});

test("CLI: missing referenced file exits 1 with CR-01", (t) => {
  const snapDir = tempSnapshot(t);
  const manifest = readJson(`${SNAP}/data/manifest.json`);
  rmSync(join(snapDir, "data", manifest.files.stock.path));
  const result = runCli(snapDir);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /CR-01/);
});

test("CLI: schema-invalid stock exits 1 with SCHEMA", (t) => {
  const snapDir = tempSnapshot(t);
  rewriteDoc(snapDir, "stock", readJson("fixtures/contract/invalid/stock-bad-enum.json"));
  const result = runCli(snapDir);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /SCHEMA/);
});

test("CLI: warning-only snapshot exits 0 with CR-08 warning", (t) => {
  const snapDir = tempSnapshot(t);
  const manifest = readJson(`${SNAP}/data/manifest.json`);
  const catalog = readJson(`${SNAP}/data/${manifest.files.catalog.path}`);
  catalog.products[0].attrs = { ...catalog.products[0].attrs, bogusattr: "x" };
  rewriteDoc(snapDir, "catalog", catalog);
  const result = runCli(snapDir);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /WARNING.*CR-08/);
});

test("CLI: 10,001 products exits 1 with CR-05", (t) => {
  const snapDir = tempSnapshot(t);
  const products = Array.from({ length: 10001 }, (_, i) => ({
    id: `p_${String(i + 1).padStart(4, "0")}`,
    name: `Generated product ${i + 1}`,
  }));
  rewriteDoc(snapDir, "catalog", { schemaVersion: 1, products });
  const result = runCli(snapDir);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /CR-05/);
});

test("CLI: no argument exits 2 (usage)", () => {
  const result = spawnSync(process.execPath, [join(repoRoot, "tools/validate.mjs")], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /usage/);
});
