import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUILTIN_FALLBACK, createStrings } from "../../cms/src/core/i18n.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EN_PATH = path.join(HERE, "..", "..", "cms", "src", "i18n", "en.json");
const en = JSON.parse(fs.readFileSync(EN_PATH, "utf8"));

const EXPECTED = {
  staleBanner: "Stock information may be out of date.",
  lastUpdated: "Last updated: {timestamp}",
  lastUpdatedUnknown: "Last updated: unknown",
  loading: "Loading the catalogue…",
  loadingSlow: "This is taking longer than usual.",
  searchLabel: "Search products",
  searchPlaceholder: "Search by name, brand or category",
  categoryLabel: "Category",
  categoryAll: "All categories",
  categoryOther: "Other",
  availabilityLabel: "Availability",
  "availability.in": "In Stock",
  "availability.low": "Few Left",
  "availability.avail": "Available",
  sortLabel: "Sort by",
  sortBestMatch: "Best match",
  sortName: "Name (A–Z)",
  sortPriceAsc: "Price: low to high",
  sortPriceDesc: "Price: high to low",
  "resultCount.one": "{n} product",
  "resultCount.other": "{n} products",
  showMore: "Show more",
  noResults: "No products match your search.",
  clearFilters: "Clear filters",
  noMatchesInCategory: "No matches in {category}. {n} in other categories.",
  searchAll: "Search all categories",
  emptyCatalogue: "No products are listed in this catalogue right now.",
  updateAvailable: "The catalogue has been updated.",
  refresh: "Refresh",
  refreshFailed: "Could not refresh the catalogue.",
  errorLoad: "The catalogue could not be loaded. Please check your connection and try again.",
  errorGeneric: "The catalogue could not be loaded.",
  errorSchema: "This catalogue needs an updated version of the page.",
  errorBrowser: "This catalogue needs a newer browser.",
  errorMultiple: "This catalogue is already shown on this page.",
  errorRender: "Something went wrong while showing the catalogue.",
  tryAgain: "Try again",
  close: "Close",
  productDetails: "Product details",
  noImage: "No image available",
  pricePerUnit: "{price} / {unit}",
};

test("4.1: i18n/en.json holds exactly the 17.2 keys and values", () => {
  assert.deepEqual(en, EXPECTED);
  assert.equal(Object.keys(en).length, 41);
});

test("4.1: the banner equals the exact 9.1 sentence and resolves through createStrings", () => {
  assert.equal(en.staleBanner, "Stock information may be out of date.");
  const t = createStrings(en, BUILTIN_FALLBACK);
  assert.equal(t("staleBanner"), "Stock information may be out of date.");
  assert.equal(t("resultCount", { n: 1 }), "1 product");
  assert.equal(t("resultCount", { n: 7 }), "7 products");
});

test("4.1/AC-12: no shipped string contains a forbidden closure term", () => {
  const text = `${Object.keys(en).join("\n")}\n${Object.values(en).join("\n")}`.toLowerCase();
  for (const term of ["closed", "closure", "holiday", "shut"]) {
    assert.ok(!text.includes(term), `forbidden term present: ${term}`);
  }
});

test("4.1: BUILTIN_FALLBACK parity with en.json (5.4 i18n.js)", () => {
  for (const key of Object.keys(BUILTIN_FALLBACK)) {
    assert.equal(en[key], BUILTIN_FALLBACK[key], `parity for ${key}`);
  }
});
