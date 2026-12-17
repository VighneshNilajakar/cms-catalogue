import { test } from "node:test";
import assert from "node:assert/strict";
import * as i18n from "../../cms/src/core/i18n.js";
import { BUILTIN_FALLBACK, createStrings, resolveText } from "../../cms/src/core/i18n.js";

test("i18n.js exports exactly resolveText, createStrings, BUILTIN_FALLBACK", () => {
  assert.deepEqual(Object.keys(i18n).sort(), ["BUILTIN_FALLBACK", "createStrings", "resolveText"]);
});

test("resolveText: strings pass through, maps resolve lang → defaultLang → en → first value (5.5)", () => {
  assert.equal(resolveText("Tea", "kn", "en"), "Tea");
  assert.equal(resolveText("", "kn", "en"), "");
  const map = { en: "Tea", kn: "ಚಹಾ", hi: "चाय" };
  assert.equal(resolveText(map, "kn", "en"), "ಚಹಾ");
  assert.equal(resolveText(map, "mr", "hi"), "चाय");
  assert.equal(resolveText(map, "mr", "fr"), "Tea");
  assert.equal(resolveText({ kn: "ಚಹಾ" }, "en", "fr"), "ಚಹಾ");
  // Non-string candidates are skipped; an empty preferred value falls through.
  assert.equal(resolveText({ en: 42, kn: "ಚಹಾ" }, "en", "en"), "ಚಹಾ");
  assert.equal(resolveText({ en: "", kn: "ಚಹಾ" }, "en", "en"), "ಚಹಾ");
});

test("resolveText: anything else resolves to empty string and never throws", () => {
  for (const value of [null, undefined, 42, true, ["Tea"], { en: 42 }, {}]) {
    assert.equal(resolveText(value, "en", "en"), "", String(value));
  }
  assert.equal(resolveText(Symbol("x"), "en", "en"), "");
  assert.equal(resolveText({ en: "Tea" }, undefined, undefined), "Tea");
  assert.equal(resolveText({ en: "Tea" }, 42, null), "Tea");
});

test("createStrings: primary table, fallback table, then the key itself", () => {
  const t = createStrings(
    { loading: "Loading…", onlyPrimary: "P" },
    { loading: "Fallback loading", onlyFallback: "F" },
  );
  assert.equal(t("loading"), "Loading…");
  assert.equal(t("onlyPrimary"), "P");
  assert.equal(t("onlyFallback"), "F");
  assert.equal(t("missingKey"), "missingKey");
  assert.equal(t(""), "");
});

test("createStrings: {name} interpolation; unknown placeholders preserved", () => {
  const t = createStrings({
    lastUpdated: "Last updated: {timestamp}",
    noMatchesInCategory: "No matches in {category}. {n} in other categories.",
    repeated: "{x} and {x}",
  });
  assert.equal(t("lastUpdated", { timestamp: "10 Dec 2026, 10:41 pm" }), "Last updated: 10 Dec 2026, 10:41 pm");
  assert.equal(t("noMatchesInCategory", { category: "Snacks", n: 3 }), "No matches in Snacks. 3 in other categories.");
  assert.equal(t("repeated", { x: "v" }), "v and v");
  assert.equal(t("lastUpdated"), "Last updated: {timestamp}");
  assert.equal(t("lastUpdated", {}), "Last updated: {timestamp}");
});

test("createStrings: one/other plurals via dotted keys and via objects", () => {
  const t = createStrings({
    "resultCount.one": "{n} product",
    "resultCount.other": "{n} products",
    things: { one: "1 thing", other: "{n} things" },
  });
  assert.equal(t("resultCount", { n: 1 }), "1 product");
  assert.equal(t("resultCount", { n: 5 }), "5 products");
  assert.equal(t("resultCount", { n: 0 }), "0 products");
  assert.equal(t("things", { n: 1 }), "1 thing");
  assert.equal(t("things", { n: 3 }), "3 things");
  assert.equal(t("things"), "{n} things");
});

test("createStrings with unusable tables still returns keys, never throws", () => {
  const t = createStrings(null, undefined);
  assert.equal(t("anything"), "anything");
  assert.equal(t("pricePerUnit", { price: "₹5", unit: "kg" }), "pricePerUnit");
  const hostile = {};
  Object.defineProperty(hostile, "boom", {
    enumerable: true,
    get() {
      throw new Error("boom");
    },
  });
  assert.equal(createStrings(hostile)("boom"), "boom");
  assert.equal(t(42), "");
});

test("BUILTIN_FALLBACK holds exactly the 17.2 subset with equal values", () => {
  assert.deepEqual({ ...BUILTIN_FALLBACK }, {
    staleBanner: "Stock information may be out of date.",
    lastUpdated: "Last updated: {timestamp}",
    lastUpdatedUnknown: "Last updated: unknown",
    loading: "Loading the catalogue…",
    categoryAll: "All categories",
    "availability.in": "In Stock",
    "availability.low": "Few Left",
    "availability.avail": "Available",
    showMore: "Show more",
    noResults: "No products match your search.",
    emptyCatalogue: "No products are listed in this catalogue right now.",
    errorGeneric: "The catalogue could not be loaded.",
    tryAgain: "Try again",
    close: "Close",
    pricePerUnit: "{price} / {unit}",
  });
  assert.ok(Object.isFrozen(BUILTIN_FALLBACK));
  const t = createStrings({}, BUILTIN_FALLBACK);
  assert.equal(t("staleBanner"), "Stock information may be out of date.");
  assert.equal(t("pricePerUnit", { price: "₹62.50", unit: "kg" }), "₹62.50 / kg");
});
