import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as contract from "../../cms/src/core/contract.js";
import {
  CONFIG_DEFAULTS,
  ERROR_CODES,
  FETCH,
  FRESHNESS,
  LIMITS,
  OTHER_CATEGORY_ID,
  PARAMS,
  PATTERN,
  RE,
  SCHEMA_VERSIONS_SUPPORTED,
  SEARCH,
  STATUSES,
} from "../../cms/src/core/contract.js";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

function schema(name) {
  return JSON.parse(readFileSync(join(repoRoot, "schemas", name), "utf8"));
}

const common = schema("common.v1.json");
const siteConfig = schema("site-config.v1.json");
const manifest = schema("manifest.v1.json");
const stock = schema("stock.v1.json");

test("contract.js is a leaf exporting exactly the 5.4 names", () => {
  const source = readFileSync(join(repoRoot, "cms/src/core/contract.js"), "utf8");
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.deepEqual(Object.keys(contract).sort(), [
    "CONFIG_DEFAULTS",
    "ERROR_CODES",
    "FETCH",
    "FRESHNESS",
    "LIMITS",
    "OTHER_CATEGORY_ID",
    "PARAMS",
    "PATTERN",
    "RE",
    "SCHEMA_VERSIONS_SUPPORTED",
    "SEARCH",
    "STATUSES",
  ]);
});

test("pattern parity: every PATTERN equals its schemas/ pattern (5.4)", () => {
  assert.equal(PATTERN.id, common.$defs.id.pattern);
  assert.equal(PATTERN.categoryId, common.$defs.categoryId.pattern);
  assert.equal(PATTERN.imageId, common.$defs.imageId.pattern);
  assert.equal(PATTERN.isoTimestamp, common.$defs.isoTimestamp.pattern);
  assert.equal(PATTERN.lang, siteConfig.properties.ui.properties.defaultLang.pattern);
  assert.equal(PATTERN.lang, common.$defs.shortStringMap.propertyNames.pattern);

  const dataPattern = siteConfig.properties.paths.properties.data.pattern;
  assert.equal(PATTERN.originPath, dataPattern);
  assert.equal(PATTERN.originPath, manifest.properties.images.properties.base.oneOf[0].pattern);
  assert.equal(
    PATTERN.httpsBase,
    manifest.properties.images.properties.base.oneOf[1].pattern,
  );
  assert.equal(
    PATTERN.httpsOrigin,
    siteConfig.properties.paths.properties.imageOrigins.items.pattern,
  );
  // dataFile is the paths.data (originPath) pattern.
  assert.equal(PATTERN.dataFile, dataPattern);

  const files = manifest.properties.files.properties;
  assert.equal(PATTERN.taxonomyFile, files.taxonomy.properties.path.pattern);
  assert.equal(PATTERN.catalogFile, files.catalog.properties.path.pattern);
  assert.equal(PATTERN.stockFile, files.stock.properties.path.pattern);
});

test("RE holds compiled regexps whose source is PATTERN", () => {
  assert.deepEqual(Object.keys(RE).sort(), Object.keys(PATTERN).sort());
  for (const [key, pattern] of Object.entries(PATTERN)) {
    assert.ok(RE[key] instanceof RegExp, `RE.${key} must be a RegExp`);
    // RegExp.source escapes "/" as "\/"; compare against the pattern source.
    assert.equal(RE[key].source.replace(/\\\//g, "/"), pattern);
  }
  assert.ok(RE.id.test("Abc-123_x"));
  assert.ok(!RE.originPath.test("//evil.com/"));
  assert.ok(!RE.originPath.test("/../x/"));
  assert.ok(RE.originPath.test("/data/"));
  assert.ok(RE.isoTimestamp.test("2026-01-15T10:30:00Z"));
  assert.ok(!RE.isoTimestamp.test("2026-01-15 10:30:00"));
});

test("exact constants of 5.4", () => {
  assert.deepEqual([...SCHEMA_VERSIONS_SUPPORTED], [1]);
  assert.deepEqual([...STATUSES], ["in", "low", "avail"]);
  assert.deepEqual(
    [...stock.properties.items.additionalProperties.properties.a.enum],
    [...STATUSES],
  );
  assert.deepEqual({ ...PARAMS }, {
    q: "cms_q",
    cat: "cms_cat",
    av: "cms_av",
    sort: "cms_sort",
    product: "cms-product",
  });
  assert.equal(OTHER_CATEGORY_ID, "__other");
  assert.deepEqual({ ...FETCH }, { timeoutMs: 15000, retryDelayMs: 800 });
  assert.deepEqual({ ...FRESHNESS }, {
    futureToleranceMs: 300000,
    defaultThresholdHours: 36,
  });
  assert.deepEqual({ ...SEARCH, boost: { ...SEARCH.boost } }, {
    maxTokens: 8,
    maxTokenLength: 40,
    boost: { name: 3, brand: 2, category: 1 },
    indexChunkSize: 500,
  });
  assert.equal(LIMITS.MIN_PRICE, 0.01);
  assert.equal(LIMITS.MAX_PRICE, 10000000);
  assert.equal(LIMITS.SUPPORTED_MAX_PRODUCTS, 10000);
  assert.equal(LIMITS.MAX_NAME_LENGTH, common.$defs.shortString.maxLength);
  assert.equal(LIMITS.MAX_PRICE, stock.properties.items.additionalProperties.properties.price.maximum);
  assert.equal(LIMITS.MIN_PRICE, stock.properties.items.additionalProperties.properties.price.minimum);
});

test("ERROR_CODES is exactly the code set of 5.3", () => {
  assert.deepEqual(Object.values(ERROR_CODES).sort(), [
    "E_BROWSER_UNSUPPORTED",
    "E_CATALOG_FETCH",
    "E_CATALOG_INVALID",
    "E_CONFIG_FETCH",
    "E_CONFIG_INVALID",
    "E_INDEX",
    "E_MANIFEST_FETCH",
    "E_MANIFEST_INVALID",
    "E_MULTIPLE_INSTANCES",
    "E_REFRESH_FAILED",
    "E_RENDER",
    "E_SCHEMA_UNSUPPORTED",
    "E_STOCK_FETCH",
    "E_STOCK_INVALID",
    "E_STRINGS_FETCH",
    "E_TAXONOMY_FETCH",
    "E_TAXONOMY_INVALID",
  ]);
});

test("CONFIG_DEFAULTS matches the schema defaults of 6.2 and defaults no data location", () => {
  const p = siteConfig.properties;
  assert.deepEqual([...CONFIG_DEFAULTS.paths.imageOrigins], p.paths.properties.imageOrigins.default);
  assert.equal(CONFIG_DEFAULTS.ui.locale, p.ui.properties.locale.default);
  assert.equal(CONFIG_DEFAULTS.ui.defaultLang, p.ui.properties.defaultLang.default);
  assert.equal(CONFIG_DEFAULTS.ui.timezone, p.ui.properties.timezone.default);
  assert.equal(CONFIG_DEFAULTS.ui.showBrand, p.ui.properties.showBrand.default);
  assert.equal(CONFIG_DEFAULTS.ui.showAvailabilityBadge, p.ui.properties.showAvailabilityBadge.default);
  assert.equal(CONFIG_DEFAULTS.ui.showDescriptionOnCard, p.ui.properties.showDescriptionOnCard.default);
  assert.equal(CONFIG_DEFAULTS.ui.showUndeclaredAttrs, p.ui.properties.showUndeclaredAttrs.default);
  assert.equal(CONFIG_DEFAULTS.search.debounceMs, p.search.properties.debounceMs.default);
  assert.equal(CONFIG_DEFAULTS.catalogue.pageSize, p.catalogue.properties.pageSize.default);
  assert.equal(CONFIG_DEFAULTS.catalogue.defaultSort, p.catalogue.properties.defaultSort.default);
  assert.equal(CONFIG_DEFAULTS.catalogue.categoryOrder, p.catalogue.properties.categoryOrder.default);
  assert.equal(CONFIG_DEFAULTS.behaviour.staleAfterHours, p.behaviour.properties.staleAfterHours.default);
  assert.equal(CONFIG_DEFAULTS.behaviour.lockPageScroll, p.behaviour.properties.lockPageScroll.default);
  assert.equal(CONFIG_DEFAULTS.behaviour.updateCheckMinutes, p.behaviour.properties.updateCheckMinutes.default);
  assert.equal(CONFIG_DEFAULTS.features.whatsappOrder, false);
  assert.equal(p.features.properties.whatsappOrder.const, false);
  // AD-26: no default may ever select a dataset location.
  assert.equal("data" in CONFIG_DEFAULTS.paths, false);
  assert.equal(CONFIG_DEFAULTS.paths.data, undefined);
});
