import { test } from "node:test";
import assert from "node:assert/strict";
import * as datasetModule from "../../cms/src/core/dataset.js";
import { buildDataset } from "../../cms/src/core/dataset.js";

const ID_IMG = "0123456789abcdef";

function taxonomy(extraCategories = [], extraDefs = []) {
  return {
    schemaVersion: 1,
    categories: [
      { id: "snacks", name: { en: "Snacks", kn: "ತಿಂಡಿಗಳು" }, parent: null },
      { id: "biscuits", name: "Biscuits", parent: "snacks" },
      { id: "drinks", name: "Drinks", parent: null },
      { id: "stationery", name: "Stationery", parent: null },
      ...extraCategories,
    ],
    attributeDefs: [
      { key: "weight", label: "Weight", type: "number", unit: "g", showOnCard: true },
      { key: "organic", label: "Organic", type: "bool" },
      { key: "flavor", label: { en: "Flavour" }, type: "text" },
      ...extraDefs,
    ],
  };
}

function stock(entries) {
  return new Map(Object.entries(entries));
}

function build({ products, stockItems, tax = taxonomy(), lang = "en", defaultLang = "en" }) {
  return buildDataset({ taxonomy: tax, products, stockItems, lang, defaultLang });
}

test("dataset.js exports exactly buildDataset", () => {
  assert.deepEqual(Object.keys(datasetModule), ["buildDataset"]);
});

test("visibility matrix + counts + orphans (E-01..E-05, E-12, E-13, E-25)", () => {
  const products = [
    {
      id: "p-in",
      name: "Maple Syrup",
      brand: "Orchid",
      desc: { en: "Tasty" },
      category: "biscuits",
      attrs: { weight: 500, organic: true, flavor: "Sweet", color: "red" },
      unit: "kg",
      image: { id: ID_IMG, alt: "Jar" },
      qty: 99,
    },
    { id: "p-low", name: "Low Item" },
    { id: "p-avail", name: "Service Item" },
    { id: "p-nostock", name: "Zero Stock" },
    { id: "p-badprice", name: "Three Decimals" },
    { id: "p-badstatus", name: "Bad Status" },
  ];
  const stockItems = stock({
    "p-in": { price: 45, a: "in" },
    "p-low": { price: 12.5, a: "low" },
    "p-avail": { price: 0.01, a: "avail" },
    "p-badprice": { price: 19.999, a: "in" },
    "p-badstatus": { price: 10, a: "lots" },
    "p-orphan": { price: 5, a: "in" },
  });
  const ds = build({ products, stockItems });
  assert.deepEqual(
    ds.eligible.map((p) => p.id),
    ["p-in", "p-low", "p-avail"],
  );
  assert.deepEqual(ds.counts, { catalogue: 6, eligible: 3, hidden: 3, orphanStock: 1 });

  const first = ds.get("p-in");
  assert.deepEqual(Object.keys(first).sort(), [
    "attrs",
    "brand",
    "categoryId",
    "desc",
    "id",
    "image",
    "name",
    "nameText",
    "parentId",
    "price",
    "status",
    "unit",
  ]);
  assert.equal(first.brand, "Orchid");
  assert.equal(first.desc, "Tasty");
  assert.equal(first.categoryId, "biscuits");
  assert.equal(first.parentId, "snacks");
  assert.equal(first.unit, "kg");
  assert.deepEqual(first.image, { id: ID_IMG, alt: "Jar" });
  assert.equal(first.price, 45);
  assert.equal(first.status, "in");
  assert.deepEqual(first.attrs, [
    { key: "weight", label: "Weight", text: "500 g", showOnCard: true },
    { key: "organic", label: "Organic", text: "Yes", showOnCard: false },
    { key: "flavor", label: "Flavour", text: "Sweet", showOnCard: false },
    { key: "color", label: "color", text: "red", showOnCard: false },
  ]);
  assert.equal("qty" in first, false);
  assert.equal(JSON.stringify(first).includes('"qty"'), false);

  assert.equal(ds.get("p-low").status, "low");
  assert.equal(ds.get("p-avail").status, "avail");
  assert.equal(ds.get("p-avail").brand, null);
  assert.equal(ds.get("p-avail").desc, null);
  assert.equal(ds.get("p-nostock"), null);
  assert.equal(ds.get("missing"), null);

  const byCode = (code) => ds.diagnostics.filter((d) => d.code === code).map((d) => d.where);
  assert.deepEqual(byCode("no-stock-entry"), ["p-nostock"]);
  assert.deepEqual(byCode("invalid-stock-entry").sort(), ["p-badprice", "p-badstatus"]);
  assert.deepEqual(byCode("orphan-stock"), ["p-orphan"]);
});

test("duplicate product ids: first wins, later skipped with diagnostic (E-19)", () => {
  const ds = build({
    products: [
      { id: "dup", name: "First" },
      { id: "dup", name: "Second" },
    ],
    stockItems: stock({ dup: { price: 5, a: "in" } }),
  });
  assert.equal(ds.eligible.length, 1);
  assert.equal(ds.get("dup").nameText, "First");
  assert.deepEqual(ds.counts, { catalogue: 2, eligible: 1, hidden: 1, orphanStock: 0 });
  assert.ok(ds.diagnostics.some((d) => d.code === "duplicate-id" && d.where === "dup"));
});

test("category fallback: missing or unknown category becomes __other (E-14, E-26)", () => {
  const ds = build({
    products: [
      { id: "a", name: "No Category" },
      { id: "b", name: "Unknown Category", category: "nope" },
      { id: "c", name: "Parent Search", category: "biscuits" },
    ],
    stockItems: stock({
      a: { price: 1, a: "in" },
      b: { price: 1, a: "in" },
      c: { price: 1, a: "in" },
    }),
  });
  assert.equal(ds.get("a").categoryId, "__other");
  assert.equal(ds.get("a").parentId, null);
  assert.equal(ds.get("b").categoryId, "__other");
  assert.equal(ds.get("c").categoryId, "biscuits");
  assert.equal(ds.get("c").parentId, "snacks");
});

test("category helpers and taxonomy structure (E-20, E-23)", () => {
  const ds = build({ products: [], stockItems: stock({}), lang: "kn", defaultLang: "en" });
  assert.equal(ds.categoryName("snacks"), "ತಿಂಡಿಗಳು");
  assert.equal(ds.categoryName("biscuits"), "Biscuits");
  assert.equal(ds.categoryName("missing"), "");
  assert.equal(ds.categoryName("__other"), "");
  assert.equal(ds.parentOf("biscuits"), "snacks");
  assert.equal(ds.parentOf("snacks"), null);
  assert.equal(ds.parentOf("missing"), null);
  assert.deepEqual(ds.categories.topLevel, ["snacks", "drinks", "stationery"]);
  assert.deepEqual(ds.categories.childrenOf.get("snacks"), ["biscuits"]);
  assert.equal(ds.categories.byId.size, 4);
  // A category with no eligible products stays in the taxonomy (E-23);
  // hiding its select option is a UI concern.
  assert.equal(ds.categories.byId.has("stationery"), true);
});

test("duplicate taxonomy ids and attribute defs: first wins with diagnostics", () => {
  const tax = taxonomy(
    [{ id: "snacks", name: "Duplicate Snacks", parent: null }],
    [{ key: "weight", label: "Duplicate Weight", type: "text" }],
  );
  const ds = build({
    products: [{ id: "p1", name: "Item", attrs: { weight: 10 } }],
    stockItems: stock({ p1: { price: 1, a: "in" } }),
    tax,
  });
  assert.equal(ds.categoryName("snacks"), "Snacks");
  assert.equal(ds.get("p1").attrs[0].label, "Weight");
  assert.ok(ds.diagnostics.some((d) => d.code === "duplicate-category"));
  assert.ok(ds.diagnostics.some((d) => d.code === "duplicate-attribute-def"));
});

test("language-map names resolve by lang, defaultLang, then first value (E-11)", () => {
  const products = [{ id: "p1", name: { kn: "ಕೆ", hi: "के", mr: "के2" } }];
  const stockItems = stock({ p1: { price: 1, a: "in" } });
  assert.equal(build({ products, stockItems, lang: "hi" }).get("p1").nameText, "के");
  assert.equal(build({ products, stockItems, lang: "en", defaultLang: "en" }).get("p1").nameText, "ಕೆ");
});

test("images: missing or invalid id becomes null; shared image kept (E-07, E-08, E-22)", () => {
  const ds = build({
    products: [
      { id: "a", name: "No Image" },
      { id: "b", name: "Bad Image", image: { id: "ZZ" } },
      { id: "c", name: "Shared One", image: { id: ID_IMG } },
      { id: "d", name: "Shared Two", image: { id: ID_IMG, alt: "Same" } },
    ],
    stockItems: stock({
      a: { price: 1, a: "in" },
      b: { price: 1, a: "in" },
      c: { price: 1, a: "in" },
      d: { price: 1, a: "in" },
    }),
  });
  assert.equal(ds.get("a").image, null);
  assert.equal(ds.get("b").image, null);
  assert.deepEqual(ds.get("c").image, { id: ID_IMG, alt: null });
  assert.deepEqual(ds.get("d").image, { id: ID_IMG, alt: "Same" });
});

test("boundary prices and long names stay eligible with exact values (E-09, E-10)", () => {
  const longName = "x".repeat(100);
  const ds = build({
    products: [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
      { id: "c", name: "C" },
      { id: "d", name: longName },
    ],
    stockItems: stock({
      a: { price: 12.5, a: "in" },
      b: { price: 0.01, a: "in" },
      c: { price: 10000000, a: "in" },
      d: { price: 5, a: "in" },
    }),
  });
  assert.deepEqual(
    ds.eligible.map((p) => p.price),
    [12.5, 0.01, 10000000, 5],
  );
  assert.equal(ds.get("d").nameText.length, 100);
});

test("eligible order is catalogue order (E-15 stability input)", () => {
  const ds = build({
    products: [
      { id: "p3", name: "Same" },
      { id: "p1", name: "Same" },
      { id: "p2", name: "Same" },
    ],
    stockItems: stock({
      p1: { price: 1, a: "in" },
      p2: { price: 1, a: "in" },
      p3: { price: 1, a: "in" },
    }),
  });
  assert.deepEqual(
    ds.eligible.map((p) => p.id),
    ["p3", "p1", "p2"],
  );
});

test("diagnostics are capped at 200 while counts keep going (7.8)", () => {
  const products = Array.from({ length: 250 }, (_, i) => ({ id: `p${i}`, name: `Item ${i}` }));
  const ds = build({ products, stockItems: stock({}) });
  assert.equal(ds.diagnostics.length, 200);
  assert.deepEqual(ds.counts, { catalogue: 250, eligible: 0, hidden: 250, orphanStock: 0 });
});

test("empty and unusable inputs build an empty dataset, never throwing", () => {
  for (const input of [{}, null, undefined, { products: "nope", stockItems: [] }]) {
    const ds = buildDataset(input);
    assert.deepEqual(ds.counts, { catalogue: 0, eligible: 0, hidden: 0, orphanStock: 0 });
    assert.equal(ds.get("x"), null);
    assert.equal(ds.categoryName("snacks"), "");
    assert.equal(ds.parentOf("snacks"), null);
  }
});
