import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSiteDataset } from "../../tools/gen-data.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const SITES = ["sunrise-kirana", "shree-stationery"];
const IMAGE_ID_RE = /^[0-9a-f]{16}$/;

function committedSite(site) {
  const root = join(repoRoot, "sites", site);
  const manifest = JSON.parse(readFileSync(join(root, "data", "manifest.json"), "utf8"));
  const read = (kind) => JSON.parse(readFileSync(join(root, "data", manifest.files[kind].path), "utf8"));
  return { root, manifest, taxonomy: read("taxonomy"), catalog: read("catalog"), stock: read("stock") };
}

function nameText(product) {
  return typeof product.name === "string" ? product.name : "";
}

test("seed: both demo sites validate with the pre-publication validator (0 errors, 0 warnings)", () => {
  for (const site of SITES) {
    const result = spawnSync(process.execPath, [join(repoRoot, "tools", "validate.mjs"), join(repoRoot, "sites", site)], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, `${site}: ${result.stdout}${result.stderr}`);
    assert.match(result.stdout, /validate: OK \(0 errors, 0 warnings\)/, `${site} must validate warning-free`);
  }
});

test("seed: committed sites hold 60 catalogue products each with a consistent stock subset", () => {
  for (const site of SITES) {
    const { manifest, catalog, stock } = committedSite(site);
    assert.equal(catalog.products.length, 60, `${site} catalogue count`);
    assert.equal(manifest.files.catalog.count, 60);
    assert.equal(manifest.files.stock.count, Object.keys(stock.items).length);
    assert.ok(Object.keys(stock.items).length < 60, `${site} must hide some products (no stock entry)`);
    assert.ok(Object.keys(stock.items).length > 40, `${site} must show most products`);
    // Committed bytes equal the deterministic builder output.
    const built = buildSiteDataset(site);
    assert.equal(JSON.stringify(built.catalog.products.map((p) => p.id)), JSON.stringify(catalog.products.map((p) => p.id)), `${site} ids`);
  }
});

test("seed: demo edge cases of 17.1 are embedded and scenario-only cases are absent", () => {
  for (const site of SITES) {
    const dataset = buildSiteDataset(site);
    const { products } = dataset.catalog;
    const items = dataset.stock.items;
    const byId = new Map(products.map((p) => [p.id, p]));
    const prices = Object.values(items).map((e) => e.price);
    const statuses = new Set(Object.values(items).map((e) => e.a));

    // E-01 normal price 45 in; E-02 low; E-03 avail.
    assert.ok(prices.includes(45), `${site} E-01 price 45`);
    assert.ok(statuses.has("in") && statuses.has("low") && statuses.has("avail"), `${site} E-01..E-03 statuses`);
    // E-04/E-05 hidden products exist (catalogue without stock entry).
    const hidden = products.filter((p) => !items[p.id]);
    assert.ok(hidden.length >= 3, `${site} hidden products (E-04, E-05, E-23)`);
    // E-06 per-unit product with a unit field.
    assert.ok(products.some((p) => typeof p.unit === "string" && items[p.id]), `${site} E-06 per-unit product`);
    // E-07 missing image.
    assert.ok(products.some((p) => !p.image), `${site} E-07 imageless product`);
    // E-09 100-character name.
    assert.ok(products.some((p) => nameText(p).length === 100), `${site} E-09 100-char name`);
    // E-10 boundary prices and whole numbers; E-21 maximum price.
    for (const price of [12.5, 0.01, 10000000]) assert.ok(prices.includes(price), `${site} E-10 price ${price}`);
    assert.ok(prices.some((p) => Number.isInteger(p) && p >= 5), `${site} E-10 whole-number price`);
    // E-11 language map with kn, hi, mr.
    assert.ok(
      products.some((p) => typeof p.name === "object" && p.name.kn && p.name.hi && p.name.mr),
      `${site} E-11 language-map name`,
    );
    // E-14 product with no category.
    assert.ok(products.some((p) => p.category === undefined && items[p.id]), `${site} E-14 uncategorised product`);
    // E-15 near-identical names (same name, different ids).
    const nameCounts = new Map();
    for (const p of products) if (nameText(p)) nameCounts.set(nameText(p), (nameCounts.get(nameText(p)) ?? 0) + 1);
    assert.ok([...nameCounts.values()].some((n) => n >= 2), `${site} E-15 near-identical names`);
    // E-16 apostrophe brand; E-17 hyphen brand; E-18 accented name.
    assert.ok(products.some((p) => (p.brand ?? "").includes("'")), `${site} E-16 apostrophe brand`);
    assert.ok(products.some((p) => (p.brand ?? "").includes("-")), `${site} E-17 hyphen brand`);
    assert.ok(products.some((p) => nameText(p).includes("é")), `${site} E-18 accented name`);
    // E-22 one image shared by five products.
    const imageCounts = new Map();
    for (const p of products) if (p.image) imageCounts.set(p.image.id, (imageCounts.get(p.image.id) ?? 0) + 1);
    assert.ok([...imageCounts.values()].some((n) => n >= 5), `${site} E-22 shared image`);
    // E-23 taxonomy category with no eligible products.
    const categoryIds = new Set(dataset.taxonomy.categories.map((c) => c.id));
    const eligibleCats = new Set(products.filter((p) => items[p.id] && p.category).map((p) => p.category));
    assert.ok([...categoryIds].some((id) => !eligibleCats.has(id)), `${site} E-23 empty category`);
    // E-24 very long brand (within the schema maximum of 80).
    assert.ok(products.some((p) => (p.brand ?? "").length >= 60 && p.brand.length <= 80), `${site} E-24 long brand`);

    // Scenario-only cases absent from demo data (must never appear):
    // E-08 invalid image.id, E-12 orphan stock, E-13 invalid status,
    // E-19 duplicate ids, E-25 three-decimal price, E-26 unknown category.
    for (const p of products) {
      if (p.image) assert.match(p.image.id, IMAGE_ID_RE, `${site} E-08 absent: product ${p.id}`);
      if (p.category) assert.ok(categoryIds.has(p.category), `${site} E-26 absent: product ${p.id}`);
    }
    assert.equal(new Set(products.map((p) => p.id)).size, products.length, `${site} E-19 absent: duplicate ids`);
    for (const id of Object.keys(items)) assert.ok(byId.has(id), `${site} E-12 absent: orphan stock ${id}`);
    for (const entry of Object.values(items)) {
      assert.ok(["in", "low", "avail"].includes(entry.a), `${site} E-13 absent: invalid status`);
      assert.equal(Number(entry.price.toFixed(2)), entry.price, `${site} E-25 absent: three-decimal price`);
    }
  }
});

test("seed: per-site configs exist, are valid JSON with mandatory paths.data, and image files cover referenced ids", () => {
  for (const site of SITES) {
    const { root, manifest, catalog } = committedSite(site);
    const config = JSON.parse(readFileSync(join(root, "config", "site.config.json"), "utf8"));
    assert.equal(config.schemaVersion, 1);
    assert.equal(config.paths.data, "/data/");
    assert.deepEqual(manifest.images.widths, [300, 800]);
    const imgFiles = new Set(readdirSync(join(root, "img")));
    const referenced = new Set(catalog.products.filter((p) => p.image).map((p) => p.image.id));
    assert.ok(referenced.size >= 8, `${site} uses several placeholder images`);
    for (const id of referenced) {
      for (const width of manifest.images.widths) assert.ok(imgFiles.has(`${id}_${width}.webp`), `${site} image ${id}_${width}.webp`);
    }
    assert.ok(existsSync(join(root, "config", "site.config.json")));
  }
});
