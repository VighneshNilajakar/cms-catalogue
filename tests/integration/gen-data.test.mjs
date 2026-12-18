import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { generateFromDocs, buildSiteDataset, minimalConfigDoc, DEFAULT_LAST_SYNC_AT, derivePublishedAt } from "../../tools/gen-data.mjs";
import { placeholderSpec } from "../../tools/lib/images.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

function tempDirs(t) {
  const base = mkdtempSync(join(tmpdir(), "cms-gen-"));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return { base, dest: join(base, "site"), staging: join(base, "staging") };
}

function snapshotBytes(root) {
  const out = new Map();
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir).sort()) {
      const abs = join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      if (statSync(abs).isDirectory()) walk(abs, r);
      else out.set(r, readFileSync(abs));
    }
  };
  if (existsSync(root)) walk(root, "");
  return out;
}

function assertSameBytes(a, b, label) {
  assert.deepEqual([...a.keys()].sort(), [...b.keys()].sort(), `${label}: file lists differ`);
  for (const key of a.keys()) assert.ok(a.get(key).equals(b.get(key)), `${label}: bytes differ for ${key}`);
}

function runValidate(dir) {
  return spawnSync(process.execPath, [join(repoRoot, "tools", "validate.mjs"), dir], { cwd: repoRoot, encoding: "utf8" });
}

function smallDocs() {
  const specs = [placeholderSpec({ letter: "S", bg: "#1b6e3c" }), placeholderSpec({ letter: "B", bg: "#2b6cb0" })];
  return {
    taxonomy: {
      schemaVersion: 1,
      categories: [
        { id: "snacks", name: "Snacks", parent: null, order: 20 },
        { id: "biscuits", name: "Biscuits", parent: "snacks", order: 21 },
      ],
      attributeDefs: [{ key: "pack_size", label: "Pack size", type: "text", showOnCard: true }],
    },
    catalog: {
      schemaVersion: 1,
      products: [
        { id: "p_0001", name: "Alpha Biscuits", brand: "Alpha", category: "biscuits", attrs: { pack_size: "100 g" }, image: { id: specs[0].id } },
        { id: "p_0002", name: "Beta Biscuits", brand: "Beta", category: "biscuits", image: { id: specs[1].id } },
      ],
    },
    stock: { schemaVersion: 1, items: { p_0001: { price: 10, a: "in" }, p_0002: { price: 20, a: "low" } } },
    imageSpecs: specs,
  };
}

const genOpts = (dirs, docs, extra = {}) => ({
  destRoot: dirs.dest,
  stagingRoot: dirs.staging,
  taxonomy: docs.taxonomy,
  catalog: docs.catalog,
  stock: docs.stock,
  imageSpecs: docs.imageSpecs,
  businessId: "biz_test",
  configDoc: minimalConfigDoc(),
  ...extra,
});

test("T-GEN: staged candidate passes the validator before anything reaches the destination, destination then validates", async (t) => {
  const dirs = tempDirs(t);
  const docs = smallDocs();
  const result = await generateFromDocs(genOpts(dirs, docs));
  // Staging snapshot (including its manifest) validated inside the generator.
  assert.equal(existsSync(join(dirs.staging, "data", "manifest.json")), true);
  // Destination passes the standalone validator.
  const check = runValidate(dirs.dest);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  const manifest = JSON.parse(readFileSync(join(dirs.dest, "data", "manifest.json"), "utf8"));
  assert.equal(manifest.datasetVersion, 1);
  assert.equal(manifest.files.catalog.count, 2);
  assert.equal(manifest.files.stock.count, 2);
  assert.equal(result.manifest.files.catalog.path, manifest.files.catalog.path);
  // Referenced images exist at every width and are square WebP (10.2).
  for (const product of docs.catalog.products) {
    for (const width of [300, 800]) {
      const file = join(dirs.dest, "img", `${product.image.id}_${width}.webp`);
      assert.equal(existsSync(file), true, `missing ${file}`);
      const meta = await sharp(readFileSync(file)).metadata();
      assert.equal(meta.format, "webp");
      assert.equal(meta.width, width);
      assert.equal(meta.height, width);
    }
  }
});

test("T-GEN: byte-identical on a second run (fresh destinations and same destination)", async (t) => {
  const docs = smallDocs();
  const d1 = tempDirs(t);
  const d2 = tempDirs(t);
  await generateFromDocs(genOpts(d1, docs));
  await generateFromDocs(genOpts(d2, docs));
  assertSameBytes(snapshotBytes(d1.dest), snapshotBytes(d2.dest), "two fresh destinations");
  const before = snapshotBytes(d1.dest);
  await generateFromDocs(genOpts(d1, docs));
  assertSameBytes(before, snapshotBytes(d1.dest), "same destination rerun");
});

test("T-GEN: manifest is written after the hashed files it references (6.3.1 operation 4)", async (t) => {
  const dirs = tempDirs(t);
  const order = [];
  await generateFromDocs(genOpts(dirs, smallDocs(), { onWrite: (rel) => order.push(rel) }));
  const manifestAt = order.indexOf("data/manifest.json");
  assert.ok(manifestAt >= 0, "manifest was written");
  assert.equal(manifestAt, order.length - 1, `manifest must be last, wrote: ${order.join(", ")}`);
  for (const rel of order) {
    if (/^data\/(taxonomy|catalog|stock)\./.test(rel)) assert.ok(order.indexOf(rel) < manifestAt, `${rel} after manifest`);
  }
});

test("T-GEN: deliberately broken candidates fail validation and leave the destination byte-identical", async (t) => {
  const dirs = tempDirs(t);
  const docs = smallDocs();
  await generateFromDocs(genOpts(dirs, docs));
  const before = snapshotBytes(dirs.dest);
  for (const tamper of ["hash", "count", "orphan"]) {
    await assert.rejects(
      () => generateFromDocs(genOpts(dirs, docs, { tamper })),
      (e) => /failed validation/.test(e.message),
      `tamper ${tamper} must fail validation`,
    );
    assertSameBytes(before, snapshotBytes(dirs.dest), `destination after tamper ${tamper}`);
  }
  // Previous manifest still validates.
  assert.equal(runValidate(dirs.dest).status, 0);
});

test("T-GEN: previous-snapshot files are retained; datasetVersion rises only when data changes", async (t) => {
  const dirs = tempDirs(t);
  const docs = smallDocs();
  const first = await generateFromDocs(genOpts(dirs, docs));
  const secondDocs = smallDocs();
  secondDocs.catalog.products[0] = { ...secondDocs.catalog.products[0], name: "Alpha Biscuits Large" };
  const second = await generateFromDocs(genOpts(dirs, secondDocs));
  assert.equal(second.manifest.datasetVersion, first.manifest.datasetVersion + 1);
  // Old hashed catalog is still present (one-publish-cycle retention).
  assert.equal(existsSync(join(dirs.dest, "data", first.manifest.files.catalog.path)), true);
  assert.equal(existsSync(join(dirs.dest, "data", second.manifest.files.catalog.path)), true);
  // Manifest-only update: same data, later lastSyncAt -> version unchanged,
  // only the manifest is written.
  const order = [];
  const third = await generateFromDocs(genOpts(dirs, secondDocs, {
    lastSyncAt: "2026-12-11T10:00:00+05:30",
    onWrite: (rel) => order.push(rel),
  }));
  assert.equal(third.manifest.datasetVersion, second.manifest.datasetVersion);
  assert.deepEqual(order, ["data/manifest.json"]);
  assert.equal(runValidate(dirs.dest).status, 0);
});

test("T-GEN: built-in minimal site datasets generate valid snapshots (step 3.1 core)", async (t) => {
  for (const site of ["sunrise-kirana", "shree-stationery"]) {
    const dirs = tempDirs(t);
    const dataset = buildSiteDataset(site);
    await generateFromDocs({
      destRoot: dirs.dest,
      stagingRoot: dirs.staging,
      taxonomy: dataset.taxonomy,
      catalog: dataset.catalog,
      stock: dataset.stock,
      imageSpecs: dataset.imageSpecs,
      businessId: dataset.businessId,
      configDoc: minimalConfigDoc(),
    });
    const check = runValidate(dirs.dest);
    assert.equal(check.status, 0, `${site}: ${check.stdout}`);
  }
});

test("derivePublishedAt: +168s in the same offset, deterministic", () => {
  assert.equal(derivePublishedAt("2026-12-10T22:41:07+05:30"), "2026-12-10T22:43:55+05:30");
  assert.equal(derivePublishedAt(DEFAULT_LAST_SYNC_AT), derivePublishedAt(DEFAULT_LAST_SYNC_AT));
  assert.equal(derivePublishedAt("2026-12-10T22:41:07Z"), "2026-12-10T22:43:55Z");
});
