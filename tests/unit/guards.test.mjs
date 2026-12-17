import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as guards from "../../cms/src/core/guards.js";
import {
  guardCatalogue,
  guardManifest,
  guardStock,
  guardTaxonomy,
  isValidPrice,
} from "../../cms/src/core/guards.js";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

function fixture(name) {
  return JSON.parse(readFileSync(join(repoRoot, "fixtures/contract/valid", name), "utf8"));
}

function validManifest() {
  return {
    schemaVersion: 1,
    datasetVersion: 7,
    business: { id: "sunrise-kirana" },
    lastSyncAt: "2026-12-10T22:41:07+05:30",
    publishedAt: "2026-12-10T23:00:00+05:30",
    currency: "INR",
    images: { base: "/img/", ext: "webp", widths: [220, 480] },
    files: {
      taxonomy: { path: "taxonomy.0123abcd.json", count: 3 },
      catalog: { path: "catalog.4567efab.json", count: 2 },
      stock: { path: "stock.89abcdef.json", count: 2 },
    },
  };
}

test("guards.js exports exactly the five 5.4 names", () => {
  assert.deepEqual(Object.keys(guards).sort(), [
    "guardCatalogue",
    "guardManifest",
    "guardStock",
    "guardTaxonomy",
    "isValidPrice",
  ]);
});

test("isValidPrice implements the 6.14 price rule", () => {
  for (const n of [0.01, 45, 12.5, 62.5, 9999999.99, 10000000]) {
    assert.equal(isValidPrice(n), true, String(n));
  }
  for (const n of [0, 0.001, 19.999, 10000000.01, -5, Number.NaN, Number.POSITIVE_INFINITY, "45", null, undefined]) {
    assert.equal(isValidPrice(n), false, String(n));
  }
});

test("G-02: valid manifest passes; value is a copy with copied images/files", () => {
  const raw = validManifest();
  const { value, issues } = guardManifest(raw);
  assert.notEqual(value, null);
  assert.deepEqual(issues, []);
  assert.equal(value.datasetVersion, 7);
  assert.deepEqual(value.images, { base: "/img/", ext: "webp", widths: [220, 480] });
  assert.equal(value.files.catalog.path, "catalog.4567efab.json");
  value.images.widths.push(999);
  value.files.catalog.path = "tampered.json";
  assert.deepEqual(raw.images.widths, [220, 480]);
  assert.equal(raw.files.catalog.path, "catalog.4567efab.json");
  // The committed valid fixture also passes.
  assert.notEqual(guardManifest(fixture("manifest.json")).value, null);
});

test("G-02: every listed manifest defect is fatal (value null)", () => {
  const defects = [
    null,
    [],
    "manifest",
    {},
    { ...validManifest(), schemaVersion: 2 },
    { ...validManifest(), schemaVersion: "1" },
    { ...validManifest(), datasetVersion: 0 },
    { ...validManifest(), datasetVersion: 1.5 },
    { ...validManifest(), datasetVersion: "7" },
    { ...validManifest(), currency: "inr" },
    { ...validManifest(), currency: "IN" },
    { ...validManifest(), currency: "INRR" },
    { ...validManifest(), files: undefined },
  ];
  const badPath = validManifest();
  badPath.files.catalog.path = "catalog.xyz.json";
  defects.push(badPath);
  const missingFile = validManifest();
  delete missingFile.files.stock;
  defects.push(missingFile);

  for (const raw of defects) {
    const { value, issues } = guardManifest(raw);
    assert.equal(value, null, JSON.stringify(raw)?.slice(0, 80));
    assert.ok(issues.length >= 1);
    assert.ok(issues.every((i) => i.guard === "G-02" && i.level === "error"));
  }
});

test("G-03: lastSyncAt is not guarded", () => {
  for (const lastSyncAt of [undefined, null, "not-a-date", 42]) {
    const raw = validManifest();
    raw.lastSyncAt = lastSyncAt;
    const { value, issues } = guardManifest(raw);
    assert.notEqual(value, null, String(lastSyncAt));
    assert.equal(issues.filter((i) => i.guard === "G-02").length, 0);
  }
});

test("G-04: invalid images block disables images with a warning, never fatal", () => {
  const variants = [
    undefined,
    null,
    { base: "//evil.com/", ext: "webp", widths: [220] },
    { base: "/img/", ext: "png", widths: [220] },
    { base: "/img/", ext: "webp", widths: [] },
    { base: "/img/", ext: "webp", widths: [8] },
    { base: "/img/", ext: "webp", widths: [220, 220] },
    { base: "/img/", ext: "webp", widths: [100000] },
    { base: "/img/", ext: "webp", widths: "220" },
  ];
  for (const images of variants) {
    const raw = validManifest();
    raw.images = images;
    const { value, issues } = guardManifest(raw);
    assert.notEqual(value, null);
    assert.equal(value.images, null);
    assert.ok(issues.some((i) => i.guard === "G-04" && i.level === "warn"));
  }
  const https = validManifest();
  https.images = { base: "https://cdn.example.com/img/", ext: "webp", widths: [480] };
  assert.deepEqual(guardManifest(https).value.images, https.images);
});

test("G-05: taxonomy file-level defects are fatal", () => {
  const defects = [
    null,
    [],
    { schemaVersion: 1, categories: [] },
    { schemaVersion: 1, attributeDefs: [] },
    { schemaVersion: 1, categories: {}, attributeDefs: [] },
    { schemaVersion: 2, categories: [], attributeDefs: [] },
    { schemaVersion: "1", categories: [], attributeDefs: [] },
  ];
  for (const raw of defects) {
    const { value, issues } = guardTaxonomy(raw);
    assert.equal(value, null);
    assert.ok(issues.some((i) => i.guard === "G-05" && i.level === "error"));
  }
  assert.notEqual(guardTaxonomy(fixture("taxonomy.json")).value, null);
});

test("G-06: categories with invalid id or unresolvable name are excluded", () => {
  const raw = {
    schemaVersion: 1,
    categories: [
      { id: "snacks", name: "Snacks", parent: null },
      { id: "Bad ID", name: "Bad", parent: null },
      { id: "empty-name", name: "", parent: null },
      { id: "empty-map", name: {}, parent: null },
      "junk",
      { id: "drinks", name: { en: "Drinks" }, parent: null, order: 3, surprise: 1 },
    ],
    attributeDefs: [
      { key: "weight", label: "Weight", type: "text" },
      "junk-def",
    ],
  };
  const { value, issues } = guardTaxonomy(raw);
  assert.deepEqual(
    value.categories.map((c) => c.id),
    ["snacks", "drinks"],
  );
  assert.equal(value.categories[1].order, 3);
  assert.equal("surprise" in value.categories[1], false);
  assert.equal(issues.filter((i) => i.guard === "G-06").length, 4);
  assert.deepEqual(value.attributeDefs, [{ key: "weight", label: "Weight", type: "text" }]);
  assert.ok(issues.some((i) => i.guard === "G-05" && i.path === "attributeDefs[1]"));
});

test("G-07: catalogue file-level defects return null", () => {
  assert.equal(guardCatalogue(null), null);
  assert.equal(guardCatalogue({ schemaVersion: 1 }), null);
  assert.equal(guardCatalogue({ schemaVersion: 1, products: {} }), null);
  assert.equal(guardCatalogue({ schemaVersion: 2, products: [] }), null);
  assert.equal(guardCatalogue({ schemaVersion: "1", products: [] }), null);
  assert.notEqual(guardCatalogue(fixture("catalog.json")), null);
});

test("G-08/G-09: bad products excluded, bad optional fields dropped, qty never copied", () => {
  const raw = {
    schemaVersion: 1,
    products: [
      {
        id: "p1",
        name: "Maple Syrup",
        brand: "Orchid",
        desc: { en: "Sweet" },
        category: "snacks",
        family: "fam1",
        attrs: { weight: "500g", organic: true, rating: 4.5 },
        unit: "kg",
        image: { id: "0123456789abcdef", alt: "Jar" },
      },
      { id: "bad id", name: "Bad" },
      { id: "p2", name: "" },
      { id: "p3", name: {} },
      "junk",
      {
        id: "p4",
        name: { kn: "ಹೆಸರು" },
        qty: 5,
        brand: "",
        desc: 42,
        category: "Bad Cat",
        family: "bad family!",
        attrs: { good: "x", "Bad Key": 1, badtype: { nested: true }, count: 2 },
        unit: "KG",
        image: { id: "ZZ", alt: "Nope" },
      },
      { id: "p5", name: "Plain", unit: null, image: { id: "fedcba9876543210", alt: 42 } },
      { id: "p1", name: "Duplicate Id" },
    ],
  };
  const result = guardCatalogue(raw);
  assert.notEqual(result, null);
  assert.equal(result.skipped, 4);
  assert.deepEqual(
    result.products.map((p) => p.id),
    ["p1", "p4", "p5", "p1"],
  );
  const [first, cleaned, plain] = result.products;
  assert.equal(first.brand, "Orchid");
  assert.deepEqual(first.attrs, { weight: "500g", organic: true, rating: 4.5 });
  assert.equal("qty" in cleaned, false);
  assert.deepEqual(Object.keys(cleaned).sort(), ["attrs", "id", "name"]);
  assert.deepEqual(cleaned.attrs, { good: "x", count: 2 });
  assert.deepEqual(plain.image, { id: "fedcba9876543210" });
  assert.equal(plain.unit, null);
  const g09Paths = result.issues.filter((i) => i.guard === "G-09").map((i) => i.path);
  for (const path of [
    "products[5].brand",
    "products[5].desc",
    "products[5].category",
    "products[5].family",
    "products[5].attrs.Bad Key",
    "products[5].attrs.badtype",
    "products[5].unit",
    "products[5].image",
    "products[6].image.alt",
  ]) {
    assert.ok(g09Paths.includes(path), path);
  }
  assert.equal(result.issues.filter((i) => i.guard === "G-08").length, 4);
});

test("G-10/G-11: stock file-level defects and entry exclusion", () => {
  assert.equal(guardStock(null), null);
  assert.equal(guardStock({ schemaVersion: 1 }), null);
  assert.equal(guardStock({ schemaVersion: 1, items: [] }), null);
  assert.equal(guardStock({ schemaVersion: 2, items: {} }), null);

  const raw = {
    schemaVersion: 1,
    items: {
      p1: { price: 45, a: "in", qty: 9 },
      p2: { price: 19.999, a: "in" },
      p3: { price: 10, a: "lots" },
      p4: { a: "low" },
      p5: "junk",
      "bad id!": { price: 1, a: "in" },
      p6: { price: 0.01, a: "avail" },
    },
  };
  const result = guardStock(raw);
  assert.notEqual(result, null);
  assert.equal(result.skipped, 5);
  assert.deepEqual([...result.items.keys()].sort(), ["p1", "p6"]);
  assert.deepEqual(result.items.get("p1"), { price: 45, a: "in" });
  assert.equal(result.issues.filter((i) => i.guard === "G-11").length, 5);
  assert.notEqual(guardStock(fixture("stock.json")), null);
});

test("guards never throw on hostile input", () => {
  const hostile = {};
  Object.defineProperty(hostile, "schemaVersion", {
    enumerable: true,
    get() {
      throw new Error("boom");
    },
  });
  assert.equal(guardManifest(hostile).value, null);
  assert.equal(guardTaxonomy(hostile).value, null);
  assert.equal(guardCatalogue(hostile), null);
  assert.equal(guardStock(hostile), null);
  for (const fn of [guardManifest, guardTaxonomy]) {
    assert.equal(fn(Symbol("x")).value, null);
  }
  assert.equal(guardCatalogue(Symbol("x")), null);
  assert.equal(guardStock(undefined), null);
  assert.equal(isValidPrice(Symbol("x")), false);
});
