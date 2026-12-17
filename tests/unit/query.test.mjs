import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDataset } from "../../cms/src/core/dataset.js";
import { runQuery } from "../../cms/src/core/query.js";
import { buildIndex } from "../../cms/src/core/search.js";
import * as queryModule from "../../cms/src/core/query.js";

const TAXONOMY = {
  schemaVersion: 1,
  categories: [
    { id: "snacks", name: "Snacks", parent: null },
    { id: "biscuits", name: "Biscuits", parent: "snacks" },
    { id: "drinks", name: "Drinks", parent: null },
  ],
  attributeDefs: [],
};

async function snapshot() {
  const products = [
    { id: "a", name: "Banana Chips", brand: "Sun", category: "biscuits" },
    { id: "b", name: "Apple Juice", brand: "Sun", category: "drinks" },
    { id: "c", name: "Cherry Biscuits", brand: "Moon", category: "biscuits" },
    { id: "d", name: "Date Soda", brand: "Moon" },
    { id: "e", name: "Apple Pie", brand: "Moon", category: "snacks" },
  ];
  const stockItems = new Map([
    ["a", { price: 30, a: "in" }],
    ["b", { price: 10, a: "low" }],
    ["c", { price: 20, a: "avail" }],
    ["d", { price: 20, a: "in" }],
    ["e", { price: 10, a: "in" }],
  ]);
  const dataset = buildDataset({
    taxonomy: TAXONOMY,
    products,
    stockItems,
    lang: "en",
    defaultLang: "en",
  });
  const indexDocs = dataset.eligible.map((p) => ({
    ...p,
    categoryText: [dataset.categoryName(p.categoryId), p.parentId ? dataset.categoryName(p.parentId) : ""]
      .filter((s) => s !== "")
      .join(" "),
  }));
  const index = await buildIndex(indexDocs, { locale: "en" });
  return { dataset, index };
}

const OPTS = { locale: "en", defaultSort: "name" };
const ids = (result) => result.ordered.map((p) => p.id);

test("query.js exports exactly runQuery", () => {
  assert.deepEqual(Object.keys(queryModule), ["runQuery"]);
});

test("no query: all eligible in name order by default (8.7 auto)", async () => {
  const snap = await snapshot();
  const result = runQuery(snap, { q: "", cat: null, av: null, sort: null }, OPTS);
  assert.deepEqual(ids(result), ["b", "e", "a", "c", "d"]);
  assert.equal(result.total, 5);
  assert.equal(result.extras.matchesIgnoringCategory, 5);
});

test("auto sort with a query is relevance; explicit name sort ignores score (8.7)", async () => {
  const snap = await snapshot();
  const auto = runQuery(snap, { q: "apple", cat: null, av: null, sort: null }, OPTS);
  assert.deepEqual(ids(auto).sort(), ["b", "e"]);
  const banana = runQuery(snap, { q: "banana", cat: null, av: null, sort: null }, OPTS);
  assert.deepEqual(ids(banana), ["a"]);
  const named = runQuery(snap, { q: "apple", cat: null, av: null, sort: "name" }, OPTS);
  assert.deepEqual(ids(named), ["b", "e"]);
});

test("empty query with sort null falls back to catalogue.defaultSort (8.7)", async () => {
  const snap = await snapshot();
  const byPrice = runQuery(
    snap,
    { q: "", cat: null, av: null, sort: null },
    { locale: "en", defaultSort: "price_asc" },
  );
  assert.deepEqual(ids(byPrice), ["b", "e", "c", "d", "a"]);
  const desc = runQuery(
    snap,
    { q: "", cat: null, av: null, sort: null },
    { locale: "en", defaultSort: "price_desc" },
  );
  assert.deepEqual(ids(desc), ["a", "c", "d", "b", "e"]);
});

test("price sorts and name ties break by name then id (8.7)", async () => {
  const snap = await snapshot();
  assert.deepEqual(
    ids(runQuery(snap, { q: "", cat: null, av: null, sort: "price_asc" }, OPTS)),
    ["b", "e", "c", "d", "a"],
  );
  assert.deepEqual(
    ids(runQuery(snap, { q: "", cat: null, av: null, sort: "price_desc" }, OPTS)),
    ["a", "c", "d", "b", "e"],
  );
  assert.deepEqual(
    ids(runQuery(snap, { q: "apple", cat: null, av: null, sort: "price_asc" }, OPTS)),
    ["b", "e"],
  );
});

test("T-FILTER: category filter includes children and __other, ANDs with text (8.7)", async () => {
  const snap = await snapshot();
  const all = { q: "", av: null, sort: "name" };
  assert.deepEqual(ids(runQuery(snap, { ...all, cat: "snacks" }, OPTS)).sort(), ["a", "c", "e"]);
  assert.deepEqual(ids(runQuery(snap, { ...all, cat: "biscuits" }, OPTS)).sort(), ["a", "c"]);
  assert.deepEqual(ids(runQuery(snap, { ...all, cat: "__other" }, OPTS)), ["d"]);
  assert.deepEqual(ids(runQuery(snap, { ...all, cat: "drinks" }, OPTS)), ["b"]);
  assert.deepEqual(ids(runQuery(snap, { q: "apple", cat: "drinks", av: null, sort: null }, OPTS)), ["b"]);
  const none = runQuery(snap, { q: "apple", cat: "biscuits", av: null, sort: null }, OPTS);
  assert.equal(none.total, 0);
  assert.equal(none.extras.matchesIgnoringCategory, 2);
});

test("T-FILTER: availability filter is a pure status filter (8.7)", async () => {
  const snap = await snapshot();
  const inOnly = runQuery(snap, { q: "", cat: null, av: new Set(["in"]), sort: "name" }, OPTS);
  assert.deepEqual(ids(inOnly), ["e", "a", "d"]);
  const lowOnly = runQuery(snap, { q: "", cat: null, av: ["low"], sort: "name" }, OPTS);
  assert.deepEqual(ids(lowOnly), ["b"]);
  assert.deepEqual([...inOnly.extras.statusesPresent].sort(), ["avail", "in", "low"]);
});

test("category counts ignore the category filter and aggregate parents (8.8)", async () => {
  const snap = await snapshot();
  const result = runQuery(snap, { q: "", cat: "drinks", av: new Set(["in"]), sort: "name" }, OPTS);
  assert.deepEqual(ids(result), []);
  assert.equal(result.extras.matchesIgnoringCategory, 3);
  assert.equal(result.counts.get("biscuits"), 1);
  // snacks = own product e (1) + child a via parentId (1)
  assert.equal(result.counts.get("snacks"), 2);
  assert.equal(result.counts.get("__other"), 1);
  assert.equal(result.counts.get("drinks"), undefined);

  const queried = runQuery(snap, { q: "apple", cat: "biscuits", av: null, sort: null }, OPTS);
  assert.equal(queried.counts.get("drinks"), 1);
  assert.equal(queried.counts.get("snacks"), 1);
});

test("text hits are cached per snapshot without leaking order between sorts (8.8)", async () => {
  const snap = await snapshot();
  const byPrice = runQuery(snap, { q: "apple", cat: null, av: null, sort: "price_desc" }, OPTS);
  const byName = runQuery(snap, { q: "apple", cat: null, av: null, sort: "name" }, OPTS);
  const againAuto = runQuery(snap, { q: "apple", cat: null, av: null, sort: null }, OPTS);
  assert.ok(byPrice.total === 2 && byName.total === 2 && againAuto.total === 2);
  const freshSnap = await snapshot();
  assert.deepEqual(
    ids(runQuery(freshSnap, { q: "apple", cat: null, av: null, sort: null }, OPTS)).sort(),
    ["b", "e"],
  );
});

test("unusable snapshot or state yields an empty result, never throws", async () => {
  const empty = runQuery(null, null, null);
  assert.deepEqual(empty.ordered, []);
  assert.equal(empty.total, 0);
  assert.equal(empty.counts.size, 0);
  assert.equal(empty.extras.matchesIgnoringCategory, 0);
  const snap = await snapshot();
  assert.equal(runQuery(snap, undefined, OPTS).total, 5);
  assert.equal(runQuery(snap, { q: "zzz", cat: null, av: null, sort: "bogus" }, OPTS).total, 0);
});
