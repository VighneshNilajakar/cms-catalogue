import { test } from "node:test";
import assert from "node:assert/strict";
import * as searchModule from "../../cms/src/core/search.js";
import { buildIndex, normalize, search, tokenize } from "../../cms/src/core/search.js";

function P(id, name, brand, category) {
  return { id, nameText: name, brand, categoryText: category };
}

async function indexOf(docs) {
  return buildIndex(docs, { locale: "en" });
}

function ids(hits) {
  return hits.map((h) => h.id);
}

function assertScoreDescending(hits) {
  for (let i = 1; i < hits.length; i += 1) {
    assert.ok(hits[i - 1].score >= hits[i].score, `scores not descending at ${i}`);
  }
}

test("search.js exports exactly normalize, tokenize, buildIndex, search", () => {
  assert.deepEqual(Object.keys(searchModule).sort(), [
    "buildIndex",
    "normalize",
    "search",
    "tokenize",
  ]);
});

test("T-NORM: case, accents, apostrophes, punctuation runs (8.3)", () => {
  assert.equal(normalize("Café Mix"), "cafe mix");
  assert.equal(normalize("Lena's Salted"), "lenas salted");
  assert.equal(normalize("Lena’s `Salt`"), "lenas salt");
  assert.equal(normalize("Sunbite-G"), "sunbite g");
  assert.equal(normalize("  SUN--BITE__Chips!! "), "sun bite chips");
  assert.equal(normalize("éclair"), "eclair");
  assert.equal(normalize("500 g"), "500 g");
  assert.equal(normalize("ಚಹಾ"), "ಚಹಾ");
  assert.equal(normalize(null), "");
  assert.equal(normalize(undefined), "");
  assert.equal(normalize(42), "42");
});

test("T-TOKEN: tokenize splits normalised text without empties (8.3)", () => {
  assert.deepEqual(tokenize("  Sunbite-G  Chips! "), ["sunbite", "g", "chips"]);
  assert.deepEqual(tokenize("!!!"), []);
  assert.deepEqual(tokenize("a a b"), ["a", "a", "b"]);
});

test("empty and punctuation-only queries bypass the index (8.6, 8.9)", async () => {
  const index = await indexOf([P("a", "Tea", "", "")]);
  assert.equal(search(index, ""), null);
  assert.equal(search(index, "   "), null);
  assert.equal(search(index, "!!!"), null);
  assert.deepEqual(search(index, "nomatch"), []);
  const emptyIndex = await indexOf([]);
  assert.deepEqual(search(emptyIndex, "tea"), []);
  assert.equal(search(emptyIndex, ""), null);
});

test("T-SEARCH golden: identical docs rank name > brand > category (8.6)", async () => {
  const index = await indexOf([
    P("cat", "Plain Tea", "Other", "Zephyr Food"),
    P("name", "Zephyr Tea", "Other", "Food"),
    P("brand", "Plain Tea", "Zephyr", "Food"),
  ]);
  const hits = search(index, "zephyr");
  assert.deepEqual(ids(hits), ["name", "brand", "cat"]);
  assertScoreDescending(hits);
});

test("T-SEARCH golden: maple orders recorded for pinned 7.2.0 (8.6)", async () => {
  const docs = [
    P("a", "Maple Syrup", "Orchid", "Food"),
    P("b", "Orchid Jar", "Maple", "Food"),
    P("c", "Orchid Jar", "Orchid", "Maple Food"),
  ];
  const index = await indexOf(docs);
  const maple = search(index, "maple");
  // Recorded order for these exact docs on MiniSearch 7.2.0 (2026-12-17 probe).
  assert.deepEqual(ids(maple), ["a", "b", "c"]);
  assertScoreDescending(maple);

  const both = search(index, "maple orchid");
  assert.deepEqual(ids(both).sort(), ["a", "b", "c"]);
  assertScoreDescending(both);
  // Recorded order for these exact docs; 8.6 asserts score order, never an
  // absolute name>brand>category field ordering (AD-09).
  assert.deepEqual(ids(both), ["a", "b", "c"]);
});

test("T-SEARCH golden: matching in more fields scores highest (8.6)", async () => {
  const index = await indexOf([
    P("a", "Maple Syrup", "Maple", "Food"),
    P("b", "Maple Syrup", "Orchid", "Food"),
    P("c", "Orchid Jar", "Maple", "Food"),
    P("d", "Maple Jar", "Maple", "Maple Food"),
  ]);
  const hits = search(index, "maple");
  assert.equal(hits[0].id, "d");
  assert.deepEqual(ids(hits), ["d", "a", "b", "c"]);
  assertScoreDescending(hits);
});

test("T-RANK: equal scores resolve by name then id, identical for shuffled input (8.6)", async () => {
  const forward = await indexOf([
    P("b-id", "Zeta One", "X", "Y"),
    P("a-id", "Zeta One", "X", "Y"),
  ]);
  const shuffled = await indexOf([
    P("a-id", "Zeta One", "X", "Y"),
    P("b-id", "Zeta One", "X", "Y"),
  ]);
  const first = search(forward, "zeta");
  assert.deepEqual(ids(first), ["a-id", "b-id"]);
  assert.equal(first[0].score, first[1].score);
  assert.deepEqual(search(shuffled, "zeta"), first);
});

test("T-SEARCH golden: exact token beats prefix-only (8.6)", async () => {
  const index = await indexOf([
    P("pre", "Zephyrine Beta", "", ""),
    P("exact", "Zephyr Beta", "", ""),
  ]);
  assert.deepEqual(ids(search(index, "zephyr")), ["exact", "pre"]);
});

test("T-SEARCH golden: AND across tokens and fields; unmatched token → none (8.6)", async () => {
  const index = await indexOf([
    P("chips", "Sunbite Chips", "Sunbite", "Snacks"),
    P("biscuits", "Sunbite Biscuits", "Sunbite", "Snacks"),
  ]);
  assert.deepEqual(ids(search(index, "chips sun")), ["chips"]);
  assert.deepEqual(ids(search(index, "sun snacks")).sort(), ["biscuits", "chips"]);
  assert.deepEqual(search(index, "sun nothing"), []);
});

test("T-SEARCH golden: apostrophes, accents, hyphen limitation, parent category (8.6)", async () => {
  const index = await indexOf([
    P("lena", "Lena's Salted Chips", "Lena's", "Snacks"),
    P("cafe", "Café Mix", "", "Drinks"),
    P("glucose", "Sunbite-G Glucose Biscuits", "Sunbite", "Biscuits Snacks"),
  ]);
  assert.deepEqual(ids(search(index, "lenas")), ["lena"]);
  assert.deepEqual(ids(search(index, "lena's")), ["lena"]);
  assert.deepEqual(ids(search(index, "cafe")), ["cafe"]);
  assert.deepEqual(ids(search(index, "sunbite g")), ["glucose"]);
  assert.deepEqual(search(index, "sunbiteg"), []);
  assert.deepEqual(ids(search(index, "snacks")).sort(), ["glucose", "lena"]);
});

test("query cap: 8 tokens max, 40 chars per token, duplicates removed (8.4)", async () => {
  const only8 = await indexOf([P("doc8", "t1 t2 t3 t4 t5 t6 t7 t8", "", "")]);
  assert.deepEqual(ids(search(only8, "t1 t2 t3 t4 t5 t6 t7 t8 t9")), ["doc8"]);
  const only9 = await indexOf([P("doc9", "t9", "", "")]);
  assert.deepEqual(search(only9, "t1 t2 t3 t4 t5 t6 t7 t8 t9"), []);
  const long = await indexOf([P("long", "a".repeat(40), "", "")]);
  assert.deepEqual(ids(search(long, "a".repeat(41))), ["long"]);
  const dup = await indexOf([P("s", "Sunbite Chips", "Sunbite", "Snacks")]);
  assert.deepEqual(ids(search(dup, "sun sun chips")), ["s"]);
});

test("hits carry only id and score (storeFields empty, 8.4)", async () => {
  const index = await indexOf([P("a", "Tea", "Brand", "Cat")]);
  const hits = search(index, "tea");
  assert.deepEqual(Object.keys(hits[0]).sort(), ["id", "score"]);
});

test("buildIndex chunks with yields and honours abort between chunks (8.5)", async () => {
  const docs = Array.from({ length: 1100 }, (_, i) => P(`p${i}`, `Item ${i}`, "", ""));
  let yields = 0;
  const index = await buildIndex(docs, {
    locale: "en",
    chunkSize: 500,
    yieldFn: async () => {
      yields += 1;
    },
  });
  assert.equal(yields, 2);
  assert.deepEqual(ids(search(index, "item 1099")), ["p1099"]);

  const signal = { aborted: false };
  await assert.rejects(
    buildIndex(docs, {
      locale: "en",
      chunkSize: 500,
      signal,
      yieldFn: async () => {
        signal.aborted = true;
      },
    }),
    (error) => error.name === "AbortError",
  );
  await assert.rejects(
    buildIndex(docs, { locale: "en", signal: { aborted: true } }),
    (error) => error.name === "AbortError",
  );
});

test("buildIndex deduplicates ids first-wins instead of throwing (8.4)", async () => {
  const index = await indexOf([
    P("dup", "First Tea", "", ""),
    P("dup", "Second Coffee", "", ""),
  ]);
  assert.deepEqual(ids(search(index, "tea")), ["dup"]);
  assert.deepEqual(search(index, "coffee"), []);
});
