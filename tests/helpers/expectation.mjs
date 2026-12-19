// Node-side expected snapshot for browser assertions (Phase 6): builds the
// same snapshot app.js builds (guards -> dataset -> chunked index) from a
// site root's files on disk, so browser DOM order can be compared with
// runQuery output from the unit-tested core modules.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { guardCatalogue, guardManifest, guardStock, guardTaxonomy } from "../../cms/src/core/guards.js";
import { buildDataset } from "../../cms/src/core/dataset.js";
import { buildIndex } from "../../cms/src/core/search.js";
import { runQuery } from "../../cms/src/core/query.js";

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

export async function loadExpectationSnapshot(siteRootAbs, { locale = "en-IN", lang = "en" } = {}) {
  const dataDir = path.join(siteRootAbs, "data");
  const manifestRaw = await readJson(path.join(dataDir, "manifest.json"));
  const manifestGuard = guardManifest(manifestRaw);
  if (manifestGuard.value === null) throw new Error("expectation: manifest guard failed");
  const manifest = manifestGuard.value;
  const taxonomyRaw = await readJson(path.join(dataDir, manifest.files.taxonomy.path));
  const catalogRaw = await readJson(path.join(dataDir, manifest.files.catalog.path));
  const stockRaw = await readJson(path.join(dataDir, manifest.files.stock.path));
  const taxonomyGuard = guardTaxonomy(taxonomyRaw);
  const catalogGuard = guardCatalogue(catalogRaw);
  const stockGuard = guardStock(stockRaw);
  if (!taxonomyGuard.value || catalogGuard === null || stockGuard === null) {
    throw new Error("expectation: a guard failed");
  }
  const dataset = buildDataset({
    manifest,
    taxonomy: taxonomyGuard.value,
    products: catalogGuard.products,
    stockItems: stockGuard.items,
    lang,
    defaultLang: lang,
  });
  const indexed = dataset.eligible.map((product) => ({
    ...product,
    categoryText: [
      dataset.categoryName(product.categoryId),
      product.parentId ? dataset.categoryName(product.parentId) : "",
    ]
      .filter((part) => part !== "")
      .join(" "),
  }));
  const index = await buildIndex(indexed, { locale });
  return { manifest, taxonomy: taxonomyGuard.value, dataset, index };
}

export function expectedIds(snapshot, ui, options) {
  const result = runQuery(snapshot, { q: "", cat: null, av: null, sort: null, ...ui }, options);
  return { ids: result.ordered.map((p) => p.id), total: result.total, result };
}
