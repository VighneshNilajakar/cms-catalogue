import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { hash8OfBytes } from "../../tools/lib/canonical.mjs";

const readJson = (rel) => JSON.parse(readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8"));
const readBytes = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url));

function makeValidators() {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  ajv.addSchema(readJson("schemas/common.v1.json"));
  return {
    ajv,
    siteConfig: ajv.compile(readJson("schemas/site-config.v1.json")),
    manifest: ajv.compile(readJson("schemas/manifest.v1.json")),
    taxonomy: ajv.compile(readJson("schemas/taxonomy.v1.json")),
    catalog: ajv.compile(readJson("schemas/catalog.v1.json")),
    stock: ajv.compile(readJson("schemas/stock.v1.json")),
  };
}

test("one valid file per schema passes its schema (6.2-6.6)", () => {
  const v = makeValidators();
  const cases = [
    ["site-config", "siteConfig", "fixtures/contract/valid/site-config.json"],
    ["manifest", "manifest", "fixtures/contract/valid/manifest.json"],
    ["taxonomy", "taxonomy", "fixtures/contract/valid/taxonomy.json"],
    ["catalog", "catalog", "fixtures/contract/valid/catalog.json"],
    ["stock", "stock", "fixtures/contract/valid/stock.json"],
  ];
  for (const [label, key, file] of cases) {
    assert.equal(v[key](readJson(file)), true, `${label} fixture must validate: ${JSON.stringify(v[key].errors)}`);
  }
});

test("boundary values are valid (14.8)", () => {
  const v = makeValidators();
  const catalog = readJson("fixtures/contract/valid/catalog-boundaries.json");
  assert.equal(v.catalog(catalog), true, JSON.stringify(v.catalog.errors));
  const [product] = catalog.products;
  assert.equal(product.name.length, 200); // shortString maximum
  assert.equal(product.brand.length, 80); // brand maximum
  assert.equal(product.desc.length, 2000); // longString maximum

  const stock = readJson("fixtures/contract/valid/stock-boundaries.json");
  assert.equal(v.stock(stock), true, JSON.stringify(v.stock.errors));
  assert.equal(stock.items.p_bound1.price, 0.01);
  assert.equal(stock.items.p_bound2.price, 10000000);
});

test("snapshot is internally consistent: hashes, counts, references", () => {
  const v = makeValidators();
  const base = "fixtures/contract/valid/snapshot";
  const manifest = readJson(`${base}/data/manifest.json`);
  assert.equal(v.manifest(manifest), true, JSON.stringify(v.manifest.errors));
  assert.equal(v.siteConfig(readJson(`${base}/config/site.config.json`)), true);

  const docs = {};
  for (const kind of ["taxonomy", "catalog", "stock"]) {
    const path = manifest.files[kind].path;
    const bytes = readBytes(`${base}/data/${path}`);
    const m = path.match(/^([a-z]+)\.([0-9a-f]{8})\.json$/);
    assert.ok(m, `hashed file name pattern: ${path}`);
    assert.equal(m[1], kind);
    assert.equal(hash8OfBytes(bytes), m[2], `${path} name hash must equal SHA-256 prefix of its bytes`);
    docs[kind] = JSON.parse(bytes.toString("utf8"));
    assert.equal(v[kind](docs[kind]), true, `${kind} snapshot doc: ${JSON.stringify(v[kind].errors)}`);
  }

  assert.equal(manifest.files.catalog.count, docs.catalog.products.length);
  assert.equal(manifest.files.stock.count, Object.keys(docs.stock.items).length);

  const categoryIds = new Set(docs.taxonomy.categories.map((c) => c.id));
  for (const p of docs.catalog.products) {
    assert.ok(categoryIds.has(p.category), `product ${p.id} category ${p.category} exists in taxonomy`);
  }
  const productIds = new Set(docs.catalog.products.map((p) => p.id));
  for (const id of Object.keys(docs.stock.items)) {
    assert.ok(productIds.has(id), `stock id ${id} exists in catalog`);
  }
  const sortedIds = docs.catalog.products.map((p) => p.id);
  assert.deepEqual(sortedIds, [...sortedIds].sort());
});

test("snapshot image files exist for every manifest width (CR-10 shape)", () => {
  const base = "fixtures/contract/valid/snapshot";
  const manifest = readJson(`${base}/data/manifest.json`);
  const catalog = readJson(`${base}/data/${manifest.files.catalog.path}`);
  for (const p of catalog.products) {
    if (!p.image) continue;
    for (const w of manifest.images.widths) {
      const rel = `${base}/img/${p.image.id}_${w}.webp`;
      assert.ok(existsSync(new URL(`../../${rel}`, import.meta.url)), `missing ${rel}`);
      const bytes = readBytes(rel);
      assert.equal(bytes.subarray(0, 4).toString("ascii"), "RIFF");
      assert.equal(bytes.subarray(8, 12).toString("ascii"), "WEBP");
    }
  }
});

test("10,000-product catalogue validates (generated on demand, 14.8)", () => {
  const v = makeValidators();
  const products = Array.from({ length: 10000 }, (_, i) => ({
    id: `p_${String(i).padStart(4, "0")}`,
    name: `Generated product ${i}`,
  }));
  assert.equal(v.catalog({ schemaVersion: 1, products }), true, JSON.stringify(v.catalog.errors)?.slice(0, 300));
});
