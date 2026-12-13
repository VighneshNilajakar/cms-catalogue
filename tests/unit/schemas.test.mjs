import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";

const FILES = [
  "common.v1.json",
  "manifest.v1.json",
  "taxonomy.v1.json",
  "catalog.v1.json",
  "stock.v1.json",
  "site-config.v1.json",
];

function load(name) {
  return JSON.parse(readFileSync(new URL(`../../schemas/${name}`, import.meta.url), "utf8"));
}

test("all six schemas compile under Ajv 2020-12 strict mode", () => {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  const common = load("common.v1.json");
  ajv.addSchema(common);
  for (const name of FILES) {
    const schema = load(name);
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema", name);
    assert.equal(ajv.validateSchema(schema), true, `${name} must be a valid 2020-12 schema: ${ajv.errorsText()}`);
    const validate = name === "common.v1.json" ? null : ajv.compile(schema);
    if (validate) assert.equal(typeof validate, "function", name);
  }
});

test("unknown keys are rejected (additionalProperties: false policy)", () => {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  ajv.addSchema(load("common.v1.json"));
  const validateSiteConfig = ajv.compile(load("site-config.v1.json"));
  const doc = {
    schemaVersion: 1,
    paths: { data: "/data/" },
    bogusKey: true,
  };
  assert.equal(validateSiteConfig(doc), false);
  assert.match(JSON.stringify(validateSiteConfig.errors), /additionalProperties/);
});

test("single-file catalogue: catalog schema caps products at 10000 (AD-15)", () => {
  const catalog = load("catalog.v1.json");
  assert.equal(catalog.properties.products.maxItems, 10000);
  const stock = load("stock.v1.json");
  assert.equal(stock.properties.items.maxProperties, 10000);
});
