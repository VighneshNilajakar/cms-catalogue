import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDataset } from "../../cms/src/core/dataset.js";
import { runQuery } from "../../cms/src/core/query.js";

const TAXONOMY = {
  schemaVersion: 1,
  categories: [
    { id: "snacks", name: "Snacks", parent: null },
    { id: "drinks", name: "Drinks", parent: null },
  ],
  attributeDefs: [],
};

function makeDataset(n, offset = 0) {
  const products = [];
  const stockItems = new Map();
  for (let i = 0; i < n; i += 1) {
    const id = `p${String(i + offset).padStart(4, "0")}`;
    products.push({ id, name: `Item ${(i * 7) % 13} ${String.fromCharCode(97 + ((i * 5) % 26))}`, category: i % 2 ? "snacks" : "drinks" });
    stockItems.set(id, { price: 10 + ((i * 3) % 7), a: ["in", "low", "avail"][i % 3] });
  }
  return buildDataset({ taxonomy: TAXONOMY, products, stockItems, lang: "en", defaultLang: "en" });
}

// Reference: the same query on a fresh dataset object (cold cache) must match.
const uiCases = [
  { q: "", cat: null, av: null, sort: null },
  { q: "", cat: null, av: null, sort: "name" },
  { q: "", cat: null, av: null, sort: "price_asc" },
  { q: "", cat: null, av: null, sort: "price_desc" },
  { q: "", cat: "snacks", av: null, sort: "price_asc" },
  { q: "", cat: "drinks", av: new Set(["in", "low"]), sort: null },
  { q: "", cat: null, av: new Set(["avail"]), sort: "price_desc" },
];

test("G7: cached no-query order equals the order of a cold dataset for every sort/filter", () => {
  for (const defaultSort of ["name", "price_asc", "price_desc"]) {
    const warm = makeDataset(120);
    const opts = { locale: "en", defaultSort };
    for (let pass = 0; pass < 2; pass += 1) {
      for (const ui of uiCases) {
        const cold = makeDataset(120);
        const a = runQuery({ dataset: warm }, ui, opts);
        const b = runQuery({ dataset: cold }, ui, opts);
        assert.deepEqual(a.ordered.map((p) => p.id), b.ordered.map((p) => p.id), `${defaultSort} ${JSON.stringify(ui, (k, v) => (v instanceof Set ? [...v] : v))} pass ${pass}`);
        assert.equal(a.total, b.total);
        assert.deepEqual(a.counts, b.counts);
      }
    }
  }
});

test("G7: callers get a copy; mutating a result never changes later results", () => {
  const dataset = makeDataset(30);
  const opts = { locale: "en", defaultSort: "name" };
  const ui = { q: "", cat: null, av: null, sort: null };
  const first = runQuery({ dataset }, ui, opts);
  const expected = first.ordered.map((p) => p.id);
  first.ordered.reverse();
  first.ordered.length = 0;
  const second = runQuery({ dataset }, ui, opts);
  assert.deepEqual(second.ordered.map((p) => p.id), expected);
  assert.equal(dataset.eligible.length, 30);
});

test("G7: separate datasets and locales never share a cached order", () => {
  const a = makeDataset(20);
  const b = makeDataset(20, 100);
  const ui = { q: "", cat: null, av: null, sort: null };
  const ra = runQuery({ dataset: a }, ui, { locale: "en", defaultSort: "name" });
  const rb = runQuery({ dataset: b }, ui, { locale: "en", defaultSort: "name" });
  assert.ok(ra.ordered.every((p) => p.id < "p0100"));
  assert.ok(rb.ordered.every((p) => p.id >= "p0100"));
  const rc = runQuery({ dataset: a }, ui, { locale: "en", defaultSort: "price_asc" });
  assert.notDeepEqual(rc.ordered.map((p) => p.id), ra.ordered.map((p) => p.id));
});
