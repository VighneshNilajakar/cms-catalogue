import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as stateModule from "../../cms/src/core/state.js";
import { buildUrl, defaultState, historyAction, parseUrlState } from "../../cms/src/core/state.js";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const KNOWN = {
  categoryIds: new Set(["snacks", "biscuits", "drinks"]),
  productIds: new Set(["p_0101", "p_0202"]),
};

test("state.js exports exactly defaultState, parseUrlState, buildUrl, historyAction", () => {
  assert.deepEqual(Object.keys(stateModule).sort(), [
    "buildUrl",
    "defaultState",
    "historyAction",
    "parseUrlState",
  ]);
});

test("T-URL-HIST-1 (function level): no navigation or history-writing calls in state.js", () => {
  const source = readFileSync(join(repoRoot, "cms/src/core/state.js"), "utf8");
  assert.doesNotMatch(source, /\.(back|forward|go|pushState|replaceState)\s*\(/);
});

test("defaultState has the documented shape and fresh objects", () => {
  assert.deepEqual(defaultState(), { q: "", cat: null, av: null, sort: null, product: null });
  assert.notEqual(defaultState(), defaultState());
});

test("parseUrlState reads all five parameters and validates them (12.1-12.2)", () => {
  const state = parseUrlState(
    "?cms_q=tea&cms_cat=biscuits&cms_av=in,low&cms_sort=price_asc&cms-product=p_0101",
    KNOWN,
  );
  assert.equal(state.q, "tea");
  assert.equal(state.cat, "biscuits");
  assert.deepEqual([...state.av].sort(), ["in", "low"]);
  assert.equal(state.sort, "price_asc");
  assert.equal(state.product, "p_0101");
  // Without the leading ? and with foreign parameters present.
  assert.equal(parseUrlState("utm=x&cms_q=tea", KNOWN).q, "tea");
  assert.equal(parseUrlState("", KNOWN).q, "");
  assert.deepEqual(parseUrlState("?", KNOWN), defaultState());
});

test("parseUrlState: first occurrence wins; + and % decoding; malformed escapes tolerated", () => {
  assert.equal(parseUrlState("?cms_q=one&cms_q=two", KNOWN).q, "one");
  assert.equal(parseUrlState("?cms_cat=nope&cms_cat=drinks", KNOWN).cat, null);
  assert.equal(parseUrlState("?cms_q=hello+world%21", KNOWN).q, "hello world!");
  assert.equal(parseUrlState("?cms%5Fq=tea", KNOWN).q, "tea");
  assert.equal(parseUrlState("?cms_q=%E0%A4%A", KNOWN).q, "%E0%A4%A");
  assert.equal(parseUrlState("?cms_q", KNOWN).q, "");
});

test("parseUrlState normalisation: unknown values fall back to defaults (12.2)", () => {
  assert.equal(parseUrlState("?cms_cat=unknown-cat", KNOWN).cat, null);
  assert.equal(parseUrlState("?cms_cat=__other", KNOWN).cat, "__other");
  assert.equal(parseUrlState("?cms_cat=Bad%20Cat", KNOWN).cat, null);
  assert.deepEqual([...parseUrlState("?cms_av=in,bogus,low,in", KNOWN).av].sort(), ["in", "low"]);
  assert.equal(parseUrlState("?cms_av=bogus", KNOWN).av, null);
  assert.equal(parseUrlState("?cms_av=", KNOWN).av, null);
  assert.equal(parseUrlState("?cms_av=in,low,avail", KNOWN).av, null);
  assert.equal(parseUrlState("?cms_sort=banana", KNOWN).sort, null);
  assert.equal(parseUrlState("?cms-product=bad%20id", KNOWN).product, null);
  assert.equal(parseUrlState("?cms-product=p_9999", KNOWN).product, null);
  assert.equal(parseUrlState("?cms-product=p_9999", { categoryIds: new Set(), productIds: null }).product, "p_9999");
});

test("parseUrlState cuts q to 80 chars and trims it", () => {
  const long = `++${"a".repeat(100)}++`;
  assert.equal(parseUrlState(`?cms_q=${long}`, KNOWN).q, "a".repeat(80));
});

test("buildUrl: spec example — foreign params and fragment preserved (12.1)", () => {
  const url = buildUrl(
    { pathname: "/", search: "?utm=a%20b", hash: "#contact" },
    { ...defaultState(), product: "p_0101" },
  );
  assert.equal(url, "/?utm=a%20b&cms-product=p_0101#contact");
});

test("buildUrl: foreign segments byte-for-byte; CMS segments rebuilt in fixed order (12.2)", () => {
  const url = buildUrl(
    { pathname: "/shop", search: "?b=2%2F3&utm=a+b&cms_q=old&x=%7E&cms_q=older", hash: "#top" },
    { q: "green tea", cat: "drinks", av: new Set(["low", "in"]), sort: "price_desc", product: "p_0202" },
  );
  assert.equal(
    url,
    "/shop?b=2%2F3&utm=a+b&x=%7E&cms_q=green%20tea&cms_cat=drinks&cms_av=in%2Clow&cms_sort=price_desc&cms-product=p_0202#top",
  );
});

test("buildUrl omits defaults and writes no ? when nothing remains", () => {
  assert.equal(buildUrl({ pathname: "/", search: "", hash: "" }, defaultState()), "/");
  assert.equal(
    buildUrl({ pathname: "/", search: "?cms_q=x&utm=y", hash: "#h" }, defaultState()),
    "/?utm=y#h",
  );
  const all = { ...defaultState(), av: new Set(["in", "low", "avail"]) };
  assert.equal(buildUrl({ pathname: "/", search: "", hash: "" }, all), "/");
});

test("round trip: parseUrlState(buildUrl(state)) reproduces the normalised state", () => {
  const state = {
    q: "green tea",
    cat: "biscuits",
    av: new Set(["avail", "in"]),
    sort: "price_asc",
    product: "p_0101",
  };
  const url = buildUrl({ pathname: "/", search: "?utm=x", hash: "#frag" }, state);
  const reparsed = parseUrlState(url.slice(url.indexOf("?"), url.indexOf("#")), KNOWN);
  assert.equal(reparsed.q, "green tea");
  assert.equal(reparsed.cat, "biscuits");
  assert.deepEqual([...reparsed.av].sort(), ["avail", "in"]);
  assert.equal(reparsed.sort, "price_asc");
  assert.equal(reparsed.product, "p_0101");
  // Inputs are not mutated.
  assert.deepEqual([...state.av].sort(), ["avail", "in"]);
});

test("historyAction: the 12.3 decision table as data (T-URL-HIST-3 function level)", () => {
  const base = defaultState();
  assert.equal(historyAction(base, { ...base }), "none");
  assert.equal(historyAction(base, { ...base, q: "tea" }), "replace");
  assert.equal(historyAction({ ...base, q: "tea" }, base), "replace");
  assert.equal(historyAction(base, { ...base, cat: "drinks" }), "push");
  assert.equal(historyAction(base, { ...base, av: new Set(["low"]) }), "push");
  assert.equal(historyAction(base, { ...base, sort: "name" }), "push");
  assert.equal(historyAction(base, { ...base, product: "p_0101" }), "push");
  assert.equal(historyAction({ ...base, product: "p_0101" }, base), "replace");
  assert.equal(
    historyAction({ ...base, product: "p_0101" }, { ...base, product: "p_0202" }),
    "push",
  );
  // Close dominates a simultaneous search change: explicit close replaces.
  assert.equal(
    historyAction({ ...base, product: "p_0101", q: "tea" }, { ...base, q: "coffee" }),
    "replace",
  );
  // Full availability set is semantically identical to null (all on).
  assert.equal(historyAction(base, { ...base, av: new Set(["in", "low", "avail"]) }), "none");
});

test("historyAction only ever returns push/replace/none and mutates nothing (T-URL-HIST-4)", () => {
  const prev = Object.freeze({ ...defaultState(), product: "p_0101", av: new Set(["in"]) });
  const next = Object.freeze({ ...defaultState(), q: "tea" });
  const before = JSON.stringify(prev) + JSON.stringify([...prev.av]);
  const action = historyAction(prev, next);
  assert.ok(["push", "replace", "none"].includes(action));
  assert.equal(JSON.stringify(prev) + JSON.stringify([...prev.av]), before);
  for (const [a, b] of [
    [null, null],
    [undefined, {}],
    [{}, { product: "x" }],
    [{ av: "junk" }, { av: new Set(["in"]) }],
  ]) {
    assert.ok(["push", "replace", "none"].includes(historyAction(a, b)));
  }
});

test("parse/build tolerate unusable inputs without throwing", () => {
  assert.deepEqual(parseUrlState(null, null), defaultState());
  assert.deepEqual(parseUrlState(42, "junk"), defaultState());
  assert.equal(buildUrl(null, null), "");
  assert.equal(buildUrl({ pathname: "/x" }, null), "/x");
});
