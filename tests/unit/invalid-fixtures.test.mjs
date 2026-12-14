import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";

const readJson = (rel) => JSON.parse(readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8"));

function makeValidators() {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  ajv.addSchema(readJson("schemas/common.v1.json"));
  return {
    siteConfig: ajv.compile(readJson("schemas/site-config.v1.json")),
    manifest: ajv.compile(readJson("schemas/manifest.v1.json")),
    taxonomy: ajv.compile(readJson("schemas/taxonomy.v1.json")),
    catalog: ajv.compile(readJson("schemas/catalog.v1.json")),
    stock: ajv.compile(readJson("schemas/stock.v1.json")),
  };
}

const SCHEMA_FAIL_CASES = [
  // [file, schema key, expected Ajv keyword, extra error check (optional)]
  ["manifest-missing-required-key.json", "manifest", "required", (e) => e.params.missingProperty === "currency"],
  ["catalog-wrong-type.json", "catalog", "type", null],
  ["site-config-bad-pattern.json", "siteConfig", "pattern", (e) => e.instancePath === "/paths/data"],
  ["catalog-extra-key.json", "catalog", "additionalProperties", (e) => e.params.additionalProperty === "bogus"],
  ["stock-bad-enum.json", "stock", "enum", (e) => e.instancePath.endsWith("/a")],
  ["stock-bad-price.json", "stock", "minimum", (e) => e.instancePath.endsWith("/price")],
  ["catalog-bad-id.json", "catalog", "pattern", (e) => e.instancePath.endsWith("/id")],
  ["stock-qty-present.json", "stock", "additionalProperties", (e) => e.params.additionalProperty === "qty"],
  ["manifest-evil-image-base.json", "manifest", "oneOf", (e) => e.instancePath === "/images/base"],
  ["site-config-no-paths-data.json", "siteConfig", "required", (e) => e.params.missingProperty === "data" && e.instancePath === "/paths"],
];

test("schema-level invalid fixtures fail for their intended keyword (14.8)", () => {
  const v = makeValidators();
  for (const [file, key, keyword, extra] of SCHEMA_FAIL_CASES) {
    const validate = v[key];
    const doc = readJson(`fixtures/contract/invalid/${file}`);
    assert.equal(validate(doc), false, `${file} must fail the ${key} schema`);
    const errors = validate.errors ?? [];
    assert.ok(errors.length > 0, `${file} must produce errors`);
    if (extra) {
      assert.ok(
        errors.some((e) => e.keyword === keyword && extra(e)),
        `${file}: expected ${keyword} error with intended target, got ${JSON.stringify(errors)}`
      );
    } else {
      assert.ok(
        errors.some((e) => e.keyword === keyword),
        `${file}: expected a ${keyword} error, got ${JSON.stringify(errors)}`
      );
    }
  }
});

test("three-decimal price passes schema range but violates CR-11 (intended rule, step 1.5)", () => {
  const v = makeValidators();
  const doc = readJson("fixtures/contract/invalid/stock-three-decimal-price.json");
  assert.equal(v.stock(doc), true, "schema alone must not catch 3-decimal price");
  const price = doc.items.p_0001.price;
  assert.equal(price, 12.345);
  assert.notEqual(Number(price.toFixed(2)), price, "CR-11 two-decimal rule must catch this in step 1.5");
});

test("impossible calendar timestamp passes schema pattern but violates CR-13 (intended rule, step 1.5)", () => {
  const v = makeValidators();
  const doc = readJson("fixtures/contract/invalid/manifest-bad-timestamp.json");
  assert.equal(v.manifest(doc), true, "isoTimestamp regex alone must not catch Feb 30");
  const parsed = new Date(doc.lastSyncAt);
  // JS Date rolls 2026-02-30 over to March; a real calendar timestamp round-trips.
  assert.notEqual(parsed.getUTCMonth(), 1, "month rolled over => Feb 30 is not a real date");
  assert.ok(Number.isNaN(Date.parse("2026-02-30T10:00:00Z")) || parsed.getUTCDate() !== 30);
});
