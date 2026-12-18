#!/usr/bin/env node
// Deterministic dummy-data generator (Architecture.md 14.1, AD-40, AD-57,
// 6.3.1). One run follows the producer workflow of 6.3.1 in exactly this
// order (Instructions.md step 3.1):
//   1. build the candidate snapshot (taxonomy, catalogue, stock, images,
//      config copy) in a staging directory under build/, laid out like a
//      site root; nothing is written to the destination yet;
//   2. construct the manifest in staging (hashes, counts, datasetVersion,
//      lastSyncAt) so names and references are correct by construction;
//   3. validate the complete staging directory with tools/validate.mjs
//      (schemas, hash-in-file-name, CR-01..CR-13, image existence);
//   4. only if validation passed, publish to the destination: hashed data
//      files and images first, manifest.json LAST. A manifest-only change
//      writes only the manifest. Files the previous snapshot referenced
//      are never deleted (one-publish-cycle retention, 6.3.1 obligation 5);
//   5. any failure in steps 1-3 writes nothing to the destination: the
//      previous manifest and its files stay byte-identical.
//
// CLI: node tools/gen-data.mjs --site <name> [options]
//      node tools/gen-data.mjs --count <n> --out <dir>   (step 3.4)
//      node tools/gen-data.mjs --scenario <name>        (step 3.5)
// This module also exports the pipeline for integration tests (T-GEN-*);
// the CLI runs only when the file is executed directly.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { canonicalBytes, hash8OfBytes, manifestStringify, sortProductsById } from "./lib/canonical.mjs";
import { imageFilesForSpecs, placeholderSpec } from "./lib/images.mjs";
import { createRng } from "./lib/rng.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_LAST_SYNC_AT = "2026-12-10T22:41:07+05:30";
const DEFAULT_WIDTHS = [300, 800];

// publishedAt defaults to lastSyncAt + 168 s in the same UTC offset (the
// shape of the 6.3 example, 22:41:07 -> 22:43:55), keeping runs with fixed
// timestamps byte-identical. CR-13 requires publishedAt >= lastSyncAt.
export function derivePublishedAt(lastSyncAt) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(lastSyncAt || "");
  if (!m) throw new Error(`derivePublishedAt: not an ISO timestamp with offset: ${lastSyncAt}`);
  const epoch = Date.parse(lastSyncAt);
  if (!Number.isFinite(epoch)) throw new Error(`derivePublishedAt: unparseable timestamp: ${lastSyncAt}`);
  const offsetText = m[8];
  let offsetMinutes = 0;
  if (offsetText !== "Z") {
    const sign = offsetText[0] === "-" ? -1 : 1;
    offsetMinutes = sign * (Number(offsetText.slice(1, 3)) * 60 + Number(offsetText.slice(4, 6)));
  }
  const shifted = new Date(epoch + 168000 + offsetMinutes * 60000);
  const pad = (n) => String(n).padStart(2, "0");
  const base =
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}` +
    `T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}`;
  return base + (offsetText === "Z" ? "Z" : offsetText);
}

function cloneDoc(value) {
  return JSON.parse(JSON.stringify(value));
}

function readJsonIfExists(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

// datasetVersion rule (6.3): increase only when a published data file
// (taxonomy/catalogue/stock names or the images block) changed; a
// manifest-only update (only lastSyncAt) leaves it unchanged.
export function nextDatasetVersion(previousManifest, candidateFiles, candidateImages, explicitVersion) {
  if (typeof explicitVersion === "number") return explicitVersion;
  if (!previousManifest || typeof previousManifest.datasetVersion !== "number") return 1;
  const sameFiles =
    previousManifest.files?.taxonomy?.path === candidateFiles.taxonomy.path &&
    previousManifest.files?.catalog?.path === candidateFiles.catalog.path &&
    previousManifest.files?.stock?.path === candidateFiles.stock.path;
  const sameImages = JSON.stringify(previousManifest.images ?? null) === JSON.stringify(candidateImages);
  return sameFiles && sameImages ? previousManifest.datasetVersion : previousManifest.datasetVersion + 1;
}

// Test hook `--tamper <kind>` (and the tamper option below) deliberately
// breaks the staged candidate AFTER construction, before validation:
//   hash   -> manifest catalog path no longer matches its content (CR-01)
//   count  -> manifest catalog count disagrees with the file (CR-02)
//   orphan -> an extra stock entry with no product, correctly hashed and
//             counted so only CR-09 can fire
// generateFromDocs then fails validation and publishes nothing (T-GEN).
function applyTamper(tamper, docs, manifest) {
  if (!tamper) return { docs, manifest };
  const nextDocs = cloneDoc(docs);
  const nextManifest = cloneDoc(manifest);
  if (tamper === "hash") {
    const path = nextManifest.files.catalog.path;
    const flipped = path[8] === "0" ? "1" : "0";
    nextManifest.files.catalog.path = path.slice(0, 8) + flipped + path.slice(9);
  } else if (tamper === "count") {
    nextManifest.files.catalog.count += 1;
  } else if (tamper === "orphan") {
    nextDocs.stock.items.p_orphan_999 = { price: 10, a: "in" };
    const bytes = canonicalBytes(nextDocs.stock);
    nextManifest.files.stock.path = `stock.${hash8OfBytes(bytes)}.json`;
    nextManifest.files.stock.count = Object.keys(nextDocs.stock.items).length;
  } else {
    throw new Error(`unknown tamper kind: ${tamper}`);
  }
  return { docs: nextDocs, manifest: nextManifest };
}

function stageSnapshot({ stagingRoot, configBytes, docs, imageFiles, manifest }) {
  rmSync(stagingRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  mkdirSync(join(stagingRoot, "data"), { recursive: true });
  mkdirSync(join(stagingRoot, "img"), { recursive: true });
  if (configBytes) {
    mkdirSync(join(stagingRoot, "config"), { recursive: true });
    writeFileSync(join(stagingRoot, "config", "site.config.json"), configBytes);
  }
  const names = {
    taxonomy: manifest.files.taxonomy.path,
    catalog: manifest.files.catalog.path,
    stock: manifest.files.stock.path,
  };
  // Write hashed files under their manifest names (a tampered name keeps
  // the mismatch visible to CR-01 instead of silently renaming the file).
  writeFileSync(join(stagingRoot, "data", names.taxonomy), canonicalBytes(docs.taxonomy));
  writeFileSync(join(stagingRoot, "data", names.catalog), canonicalBytes(docs.catalog));
  writeFileSync(join(stagingRoot, "data", names.stock), canonicalBytes(docs.stock));
  for (const [name, bytes] of imageFiles) writeFileSync(join(stagingRoot, "img", name), bytes);
  writeFileSync(join(stagingRoot, "data", "manifest.json"), manifestStringify(manifest));
  return names;
}

export function validateStaging(stagingRoot) {
  const result = spawnSync(process.execPath, [join(REPO_ROOT, "tools", "validate.mjs"), stagingRoot], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return { ok: result.status === 0, status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

// Publish a validated staging snapshot: config (only when the destination
// has none), hashed data files and images first (skipping byte-identical
// files), manifest.json LAST. Never deletes destination files. `onWrite`
// (test hook) receives each written destination-relative path in order.
export function publishSnapshot({ stagingRoot, destRoot, manifest, onWrite }) {
  const written = [];
  const emit = (rel) => {
    const portable = rel.split(sep).join("/");
    written.push(portable);
    if (onWrite) onWrite(portable);
  };
  const copyIfChanged = (relFrom, relTo) => {
    const bytes = readFileSync(join(stagingRoot, relFrom));
    const destPath = join(destRoot, relTo);
    if (existsSync(destPath) && readFileSync(destPath).equals(bytes)) return;
    mkdirSync(dirname(destPath), { recursive: true });
    writeFileSync(destPath, bytes);
    emit(relTo);
  };
  const destConfig = join(destRoot, "config", "site.config.json");
  if (!existsSync(destConfig) && existsSync(join(stagingRoot, "config", "site.config.json"))) {
    copyIfChanged(join("config", "site.config.json"), join("config", "site.config.json"));
  }
  for (const kind of ["taxonomy", "catalog", "stock"]) {
    const name = manifest.files[kind].path;
    copyIfChanged(join("data", name), join("data", name));
  }
  const imgDir = join(stagingRoot, "img");
  // Copy every staged image file (hashed names are immutable, so skipping
  // byte-identical files cannot serve stale pixels).
  if (existsSync(imgDir)) {
    for (const name of readdirSync(imgDir).sort()) {
      copyIfChanged(join("img", name), join("img", name));
    }
  }
  copyIfChanged(join("data", "manifest.json"), join("data", "manifest.json"));
  return written;
}

// Core pipeline over explicit documents (used by --site, --count,
// --scenario-via-export, and the T-GEN integration tests).
export async function generateFromDocs({
  destRoot,
  stagingRoot,
  taxonomy,
  catalog,
  stock,
  imageSpecs = [],
  widths = DEFAULT_WIDTHS,
  businessId,
  currency = "INR",
  imagesBase = "/img/",
  lastSyncAt = DEFAULT_LAST_SYNC_AT,
  publishedAt,
  datasetVersion,
  tamper = null,
  configBytes = null,
  configDoc = null,
  onWrite = null,
}) {
  if (!destRoot || !stagingRoot) throw new Error("generateFromDocs: destRoot and stagingRoot are required");
  if (!businessId) throw new Error("generateFromDocs: businessId is required");
  const sortedWidths = [...widths].sort((a, b) => a - b);
  const docs = {
    taxonomy: cloneDoc(taxonomy),
    catalog: { schemaVersion: catalog.schemaVersion ?? 1, products: sortProductsById(cloneDoc(catalog.products)) },
    stock: cloneDoc(stock),
  };
  const fileNames = {
    taxonomy: `taxonomy.${hash8OfBytes(canonicalBytes(docs.taxonomy))}.json`,
    catalog: `catalog.${hash8OfBytes(canonicalBytes(docs.catalog))}.json`,
    stock: `stock.${hash8OfBytes(canonicalBytes(docs.stock))}.json`,
  };
  const images = { base: imagesBase, ext: "webp", widths: sortedWidths };
  const previousManifest = readJsonIfExists(join(destRoot, "data", "manifest.json"));
  const version = nextDatasetVersion(previousManifest, {
    taxonomy: { path: fileNames.taxonomy },
    catalog: { path: fileNames.catalog },
    stock: { path: fileNames.stock },
  }, images, datasetVersion);
  let manifest = {
    schemaVersion: 1,
    datasetVersion: version,
    business: { id: businessId },
    lastSyncAt,
    publishedAt: publishedAt ?? derivePublishedAt(lastSyncAt),
    currency,
    images,
    files: {
      taxonomy: { path: fileNames.taxonomy },
      catalog: { path: fileNames.catalog, count: docs.catalog.products.length },
      stock: { path: fileNames.stock, count: Object.keys(docs.stock.items).length },
    },
  };
  let effectiveDocs = docs;
  ({ docs: effectiveDocs, manifest } = applyTamper(tamper, docs, manifest));

  const imageFiles = await imageFilesForSpecs(imageSpecs, sortedWidths);
  const effectiveConfigBytes =
    configBytes ?? (configDoc ? Buffer.from(JSON.stringify(configDoc, null, 2) + "\n", "utf8") : null);
  stageSnapshot({ stagingRoot: resolve(stagingRoot), configBytes: effectiveConfigBytes, docs: effectiveDocs, imageFiles, manifest });

  const validation = validateStaging(resolve(stagingRoot));
  if (!validation.ok) {
    const error = new Error(`candidate snapshot failed validation; destination left untouched:\n${validation.output.trim()}`);
    error.validationOutput = validation.output;
    error.stagingRoot = stagingRoot;
    throw error;
  }
  const written = publishSnapshot({ stagingRoot: resolve(stagingRoot), destRoot: resolve(destRoot), manifest, onWrite });
  return { manifest, stagingRoot, destRoot, written, validationOutput: validation.output };
}

// ---- Seed datasets (step 3.2): 60 catalogue products per demo site with
// the valid demo edge cases of 17.1 embedded. Scenario-only cases (E-08,
// E-12, E-13, E-19, E-25, E-26) are deliberately absent: demo data must
// pass the pre-publication validator. All names are fictional.

const KIRANA_TAXONOMY = {
  schemaVersion: 1,
  categories: [
    { id: "staples", name: "Staples", parent: null, order: 10 },
    { id: "snacks", name: "Snacks", parent: null, order: 20 },
    { id: "biscuits", name: "Biscuits", parent: "snacks", order: 21 },
    { id: "namkeen", name: "Namkeen and chips", parent: "snacks", order: 22 },
    { id: "sweets", name: "Sweets", parent: null, order: 30 },
    { id: "beverages", name: "Beverages", parent: null, order: 40 },
    { id: "personal-care", name: "Personal care", parent: null, order: 50 },
    { id: "household", name: "Household", parent: null, order: 60 },
    { id: "festive-hampers", name: "Festive hampers", parent: null, order: 70 },
  ],
  attributeDefs: [
    { key: "pack_size", label: "Pack size", type: "text", showOnCard: true },
    { key: "veg", label: "Vegetarian", type: "bool" },
    { key: "shelf_life_days", label: "Shelf life", type: "number", unit: "days" },
  ],
};

const STATIONERY_TAXONOMY = {
  schemaVersion: 1,
  categories: [
    { id: "writing", name: "Writing", parent: null, order: 10 },
    { id: "pens", name: "Pens and pencils", parent: "writing", order: 11 },
    { id: "pencils", name: "Pencils and colours", parent: "writing", order: 12 },
    { id: "notebooks", name: "Notebooks and paper", parent: null, order: 20 },
    { id: "registers", name: "Registers", parent: "notebooks", order: 21 },
    { id: "art", name: "Art supplies", parent: null, order: 30 },
    { id: "office", name: "Office supplies", parent: null, order: 40 },
    { id: "school", name: "School essentials", parent: null, order: 50 },
    { id: "gift-wrapping", name: "Gift wrapping", parent: null, order: 60 },
  ],
  attributeDefs: [
    { key: "pack_size", label: "Pack size", type: "text", showOnCard: true },
    { key: "pages", label: "Pages", type: "number" },
    { key: "ink_colour", label: "Ink colour", type: "text" },
  ],
};

// 12 placeholder specs per site (10.7), site-tinted palettes. Products are
// assigned spec indexes; five products share spec 0 (E-22).
export function placeholderSpecsForSite(siteName) {
  const palettes = {
    "sunrise-kirana": {
      letters: ["S", "B", "N", "T", "M", "R", "G", "P", "C", "D", "F", "H"],
      bgs: ["#1b6e3c", "#2b6cb0", "#b7791f", "#975a16", "#276749", "#9b2c2c", "#2c5282", "#6b46c1", "#285e61", "#744210", "#702459", "#234e52"],
    },
    "shree-stationery": {
      letters: ["S", "P", "N", "E", "A", "C", "W", "O", "R", "G", "D", "F"],
      bgs: ["#1a365d", "#2a4365", "#2c5282", "#276749", "#975a16", "#9b2c2c", "#6b46c1", "#285e61", "#b7791f", "#702459", "#742a2a", "#234e52"],
    },
  };
  const palette = palettes[siteName];
  if (!palette) throw new Error(`unknown site for placeholder specs: ${siteName}`);
  return palette.letters.map((letter, i) => placeholderSpec({ letter, bg: palette.bgs[i] }));
}

function createSeedAccumulator(specs) {
  const products = [];
  const items = {};
  let seq = 0;
  function add(fields, stockEntry = null) {
    const { _spec, _alt, ...rest } = fields;
    seq += 1;
    const id = `p_${String(seq).padStart(4, "0")}`;
    const product = { id, ...rest };
    if (_spec !== undefined) product.image = { id: specs[_spec].id, ...(_alt ? { alt: _alt } : {}) };
    products.push(product);
    if (stockEntry) items[id] = stockEntry;
    return product;
  }
  return { products, items, add };
}

function hundredCharName(sentence) {
  let name = sentence;
  while (name.length < 100) name += " Special";
  return name.slice(0, 100);
}

function pickStatus(rng) {
  const r = rng.next();
  if (r < 0.6) return "in";
  if (r < 0.78) return "low";
  if (r < 0.9) return "avail";
  return null; // hidden: no stock entry
}

export function buildSiteDataset(siteName) {
  const specs = placeholderSpecsForSite(siteName);
  const rng = createRng(`seed-${siteName}`);
  if (siteName === "sunrise-kirana") {
    const acc = createSeedAccumulator(specs);
    // Demo edge cases of 17.1 (valid-data subset), ids in insertion order.
    acc.add({ name: "Turmeric Powder 200 g", brand: "Meena", desc: "Ground turmeric for everyday cooking.", category: "staples", attrs: { pack_size: "200 g", veg: true, shelf_life_days: 365 }, _spec: 1 }, { price: 45, a: "in" }); // E-01
    acc.add({ name: "Cold-Pressed Mustard Oil 500 ml", brand: "Harvest Gold", desc: "Kachi ghani style mustard oil.", category: "staples", attrs: { pack_size: "500 ml", veg: true }, _spec: 3 }, { price: 145, a: "low" }); // E-02
    acc.add({ name: "Fresh Barfi (made to order)", desc: "Prepared fresh. Ask in the shop for the day's flavours.", category: "sweets", unit: "kg" }, { price: 450, a: "avail" }); // E-03, E-06-style per-unit
    acc.add({ name: "Coconut Milk Powder 200 g", brand: "PureKart", desc: "Instant coconut milk powder.", category: "staples", attrs: { pack_size: "200 g", veg: true } }, null); // E-04 hidden (no stock entry)
    acc.add({ name: "Home Delivery Packing Service", desc: "Packing and doorway delivery help.", category: "household" }, null); // E-05 hidden service
    acc.add({ name: { en: "Jaggery (loose)", kn: "ಬೆಲ್ಲ (ಬಿಡಿ)", hi: "गुड़ (खुला)", mr: "गुळ (मोकळा)" }, category: "staples", unit: "kg", attrs: { veg: true } }, { price: 62.5, a: "in" }); // E-06 per-kg, E-11 language map, E-07 no image
    acc.add({ name: "Cold-Pressed Coconut Oil 500 ml", brand: "PureKart", desc: "For cooking and hair care.", category: "staples", attrs: { pack_size: "500 ml", veg: true } }, { price: 210, a: "in" }); // E-07 no image
    acc.add({ name: hundredCharName("Harvest Gold Premium Mixed Dry Fruits and Nuts Special Gift Pack for Family Festive Celebrations"), brand: "Harvest Gold", desc: "Assorted dry fruits in a gift box.", category: "sweets", attrs: { pack_size: "1 kg", veg: true }, _spec: 4 }, { price: 999, a: "in" }); // E-09
    acc.add({ name: "Instant Coffee Powder 90 g", brand: "Cafe Azul", desc: "Spray-dried instant coffee.", category: "beverages", attrs: { pack_size: "90 g", veg: true }, _spec: 8 }, { price: 12.5, a: "in" }); // E-10 price 12.5 (Rs 12.50)
    acc.add({ name: "Mint Candy Single", brand: "DailyBite", desc: "Single mint candy.", category: "sweets", attrs: { pack_size: "1 pc", veg: true }, _spec: 9 }, { price: 0.01, a: "in" }); // E-10 price 0.01
    acc.add({ name: "Complete Kitchen Grocery Bundle", brand: "Sunrise Kirana", desc: "Monthly kitchen grocery bundle.", category: "household", attrs: { pack_size: "bundle" }, _spec: 10 }, { price: 10000000, a: "in" }); // E-10/E-21 price maximum
    acc.add({ name: "Sunbite-G Glucose Biscuits", brand: "Sunbite-G", desc: "Classic glucose biscuits.", category: "biscuits", family: "fam_sunbite_g", attrs: { pack_size: "56 g", veg: true, shelf_life_days: 180 }, _spec: 0, _alt: "Sunbite-G pack" }, { price: 5, a: "in" }); // E-15/E-17/E-20/E-22
    acc.add({ name: "Sunbite-G Glucose Biscuits", brand: "Sunbite-G", desc: "Classic glucose biscuits, family size.", category: "biscuits", family: "fam_sunbite_g", attrs: { pack_size: "250 g", veg: true }, _spec: 0 }, { price: 20, a: "low" }); // E-15/E-22
    acc.add({ name: "Sunbite-G Glucose Biscuits", brand: "Sunbite-G", desc: "Classic glucose biscuits, large pack.", category: "biscuits", family: "fam_sunbite_g", attrs: { pack_size: "800 g", veg: true }, _spec: 0 }, { price: 60, a: "in" }); // E-15/E-22
    acc.add({ name: "Lena's Salted Chips", brand: "Lena's", desc: "Crisp salted potato chips.", category: "namkeen", attrs: { pack_size: "40 g", veg: true }, _spec: 0 }, { price: 10, a: "in" }); // E-16/E-22
    acc.add({ name: "Lena's Spicy Mixture", brand: "Lena's", desc: "Spicy namkeen mixture.", category: "namkeen", attrs: { pack_size: "200 g", veg: true }, _spec: 0 }, { price: 35, a: "in" }); // E-16/E-22 (fifth share of spec 0)
    acc.add({ name: "Café Mix Instant Coffee 90 g", brand: "Cafe Azul", desc: "Coffee-chicory blend.", category: "beverages", attrs: { pack_size: "90 g", veg: true }, _spec: 2 }, { price: 95, a: "in" }); // E-18 accented name
    acc.add({ name: "Loose Herbal Tea 100 g", brand: "Meena", desc: "Loose-leaf herbal tea.", attrs: { pack_size: "100 g", veg: true }, _spec: 5 }, { price: 80, a: "in" }); // E-14 no category -> Other
    acc.add({ name: "Festive Gift Hamper (pre-order)", brand: "Sunrise Kirana", desc: "Festive hampers on pre-order.", category: "festive-hampers", attrs: { pack_size: "1 hamper" } }, null); // E-23 category without eligible products
    acc.add({ name: "Stone-Ground Whole Wheat Flour 5 kg", brand: "Subhadra Heritage Agro Products and Natural Foods India Private Limited", desc: "Stone-ground atta, 5 kg pack.", category: "staples", attrs: { pack_size: "5 kg", veg: true }, _spec: 6 }, { price: 340, a: "in" }); // E-24 very long brand
    const brands = ["Sunbite", "Harvest Gold", "Meena", "PureKart", "Annapurna", "FreshNest", "DailyBite", "Kesar"];
    const items = [
      { item: "Toor Dal", cat: "staples", pack: "1 kg" }, { item: "Basmati Rice", cat: "staples", pack: "5 kg" },
      { item: "Whole Wheat Atta", cat: "staples", pack: "10 kg" }, { item: "Moong Dal", cat: "staples", pack: "500 g" },
      { item: "Refined Sugar", cat: "staples", pack: "1 kg" }, { item: "Iodised Salt", cat: "staples", pack: "1 kg" },
      { item: "Red Chilli Powder", cat: "staples", pack: "200 g" }, { item: "Flattened Rice Poha", cat: "staples", pack: "500 g" },
      { item: "Ginger Biscuits", cat: "biscuits", pack: "300 g" }, { item: "Cream Crackers", cat: "biscuits", pack: "200 g" },
      { item: "Roasted Makhana", cat: "namkeen", pack: "100 g" }, { item: "Masala Peanuts", cat: "namkeen", pack: "200 g" },
      { item: "Assorted Toffees", cat: "sweets", pack: "250 g" }, { item: "Kaju Katli", cat: "sweets", pack: "500 g" },
      { item: "Filter Coffee Powder", cat: "beverages", pack: "200 g" }, { item: "Masala Tea Leaves", cat: "beverages", pack: "250 g" },
      { item: "Bath Soap Sandalwood", cat: "personal-care", pack: "125 g" }, { item: "Herbal Shampoo", cat: "personal-care", pack: "340 ml" },
      { item: "Dishwash Gel Lemon", cat: "household", pack: "500 ml" }, { item: "Floor Cleaner 1 L", cat: "household", pack: "1 L" },
    ];
    const descs = ["Everyday family favourite.", "Fresh stock, sealed pack.", "Good value for daily use.", "Popular choice at the neighbourhood store.", "Carefully packed for freshness."];
    while (acc.products.length < 60) {
      const picked = rng.pick(items);
      const brand = rng.pick(brands);
      const status = pickStatus(rng);
      const attrs = { pack_size: picked.pack };
      if (["staples", "biscuits", "namkeen", "sweets", "beverages"].includes(picked.cat)) attrs.veg = rng.chance(0.85);
      if (rng.chance(0.5)) attrs.shelf_life_days = rng.int(30, 720);
      const fields = { name: `${brand} ${picked.item} ${picked.pack}`, brand, desc: rng.pick(descs), category: picked.cat, attrs };
      if (rng.chance(0.65)) fields._spec = rng.int(0, 11);
      acc.add(fields, status ? { price: rng.int(500, 200000) / 100, a: status } : null);
    }
    return {
      taxonomy: cloneDoc(KIRANA_TAXONOMY),
      catalog: { schemaVersion: 1, products: acc.products },
      stock: { schemaVersion: 1, items: acc.items },
      imageSpecs: specs,
      businessId: "sunrise-kirana",
    };
  }
  if (siteName === "shree-stationery") {
    const acc = createSeedAccumulator(specs);
    acc.add({ name: "Premium Ball Pen Set of 10", brand: "Shree", desc: "Smooth ball pens, blue ink.", category: "pens", attrs: { pack_size: "10 pc", ink_colour: "blue" }, _spec: 1 }, { price: 45, a: "in" }); // E-01
    acc.add({ name: "Metal Stapler No. 10", brand: "StudyMate", desc: "Metal stapler with steel top.", category: "office", attrs: { pack_size: "1 pc" }, _spec: 7 }, { price: 180, a: "low" }); // E-02
    acc.add({ name: "Custom Rubber Stamp (made to order)", brand: "Shree", desc: "Rubber stamp made to your text.", category: "office", attrs: { pack_size: "1 pc" } }, { price: 250, a: "avail" }); // E-03
    acc.add({ name: "Spiral Notebook A5 160 pages", brand: "PaperNest", desc: "Ruled spiral notebook.", category: "notebooks", attrs: { pack_size: "A5", pages: 160 } }, null); // E-04 hidden
    acc.add({ name: "Lamination Service", desc: "Document lamination, counter service.", category: "office" }, null); // E-05 hidden service
    acc.add({ name: "A4 Copier Paper Per Ream", brand: "PaperNest", desc: "75 GSM copier paper, 500 sheets.", category: "notebooks", unit: "ream", attrs: { pack_size: "500 sheets" }, _spec: 2 }, { price: 290, a: "in" }); // E-06 per-unit pricing
    acc.add({ name: "Wooden Ruler 30 cm", brand: "StudyMate", desc: "Wooden scale, 30 cm.", category: "school", attrs: { pack_size: "30 cm" } }, { price: 18, a: "in" }); // E-07 no image
    acc.add({ name: hundredCharName("Shree Saraswati Premium Handmade Cotton Paper Sketch Notebook Gift Pack for Art Students"), brand: "Shree", desc: "Handmade cotton paper sketch book.", category: "art", attrs: { pack_size: "gift pack", pages: 100 }, _spec: 4 }, { price: 750, a: "in" }); // E-09
    acc.add({ name: "Gel Pen Refill Blue", brand: "Shree-Pro", desc: "Gel pen refill, blue.", category: "pens", attrs: { pack_size: "1 pc", ink_colour: "blue" }, _spec: 5 }, { price: 12.5, a: "in" }); // E-10 price 12.5
    acc.add({ name: "Pencil Cap Single", brand: "StudyMate", desc: "Single pencil cap.", category: "pencils", attrs: { pack_size: "1 pc" }, _spec: 9 }, { price: 0.01, a: "in" }); // E-10 price 0.01
    acc.add({ name: "Complete School Kit Bundle", brand: "Shree Stationery", desc: "Full school-year stationery kit.", category: "school", attrs: { pack_size: "bundle" }, _spec: 10 }, { price: 10000000, a: "in" }); // E-10/E-21
    acc.add({ name: "Shree-Pro Gel Pen Blue", brand: "Shree-Pro", desc: "Gel pen, blue ink.", category: "pens", family: "fam_shreepro_gel_blue", attrs: { pack_size: "1 pc", ink_colour: "blue" }, _spec: 0, _alt: "Shree-Pro gel pen" }, { price: 15, a: "in" }); // E-15/E-17/E-22
    acc.add({ name: "Shree-Pro Gel Pen Blue", brand: "Shree-Pro", desc: "Gel pens, blue ink, pack of five.", category: "pens", family: "fam_shreepro_gel_blue", attrs: { pack_size: "5 pc", ink_colour: "blue" }, _spec: 0 }, { price: 65, a: "in" }); // E-15/E-22
    acc.add({ name: "Shree-Pro Gel Pen Blue", brand: "Shree-Pro", desc: "Gel pens, blue ink, pack of ten.", category: "pens", family: "fam_shreepro_gel_blue", attrs: { pack_size: "10 pc", ink_colour: "blue" }, _spec: 0 }, { price: 120, a: "low" }); // E-15/E-22
    acc.add({ name: "Mira's Sketch Pens 24 Shades", brand: "Mira's", desc: "Sketch pens in 24 shades.", category: "art", attrs: { pack_size: "24 pc" }, _spec: 0 }, { price: 180, a: "in" }); // E-16/E-22
    acc.add({ name: "Mira's Colour Pencils 12 Shades", brand: "Mira's", desc: "Colour pencils, 12 shades.", category: "pencils", attrs: { pack_size: "12 pc" }, _spec: 0 }, { price: 95, a: "in" }); // E-16/E-22 (fifth share of spec 0)
    acc.add({ name: "Café Sketch Notebook", brand: "PaperNest", desc: "Sketch notebook for cafe journalling.", category: "art", attrs: { pack_size: "A5", pages: 120 }, _spec: 3 }, { price: 220, a: "in" }); // E-18 accented name
    acc.add({ name: "Spare Spiral Binding Rings", brand: "StudyMate", desc: "Pack of spare binding rings.", attrs: { pack_size: "10 pc" }, _spec: 6 }, { price: 40, a: "in" }); // E-14 no category -> Other
    acc.add({ name: "Gift Wrapping Paper Roll (pre-order)", brand: "Shree Stationery", desc: "Gift wrap rolls on pre-order.", category: "gift-wrapping", attrs: { pack_size: "roll" } }, null); // E-23
    acc.add({ name: "Recycled A4 Practice Paper 400 sheets", brand: "Shree Saraswati Heritage Paper and Stationery Products India Private Limited", desc: "Recycled practice paper.", category: "notebooks", attrs: { pack_size: "400 sheets", pages: 400 }, _spec: 8 }, { price: 320, a: "in" }); // E-24 very long brand
    acc.add({ name: { en: "Dust-Free Eraser", kn: "ಧೂಳು-ಮುಕ್ತ ಎರೇಸರ್", hi: "धूल-रहित इरेज़र", mr: "धूळ-मुक्त खोडरबर" }, brand: "StudyMate", desc: "Soft dust-free eraser.", category: "pencils", attrs: { pack_size: "1 pc" } }, { price: 8, a: "in" }); // E-11 language map, E-07 no image
    const brands = ["Shree", "Shree-Pro", "PaperNest", "StudyMate", "ArtKart", "BrightLeaf", "Campus", "Mira's"];
    const items = [
      { item: "Ball Pen Black", cat: "pens", pack: "1 pc", ink: "black" }, { item: "Ball Pen Red", cat: "pens", pack: "1 pc", ink: "red" },
      { item: "HB Pencils Pack", cat: "pencils", pack: "10 pc" }, { item: "Long Notebook Ruled", cat: "notebooks", pack: "172 pages", pages: 172 },
      { item: "Attendance Register", cat: "registers", pack: "200 pages", pages: 200 }, { item: "Chart Paper Sheets", cat: "art", pack: "20 pc" },
      { item: "Water Colour Set", cat: "art", pack: "12 colours" }, { item: "Paper Clips Box", cat: "office", pack: "100 pc" },
      { item: "Glue Stick", cat: "school", pack: "15 g" }, { item: "Geometry Box", cat: "school", pack: "1 box" },
      { item: "Sticky Notes Yellow", cat: "office", pack: "100 sheets" }, { item: "Highlighter Pen", cat: "pens", pack: "1 pc", ink: "yellow" },
    ];
    const descs = ["Everyday school and office favourite.", "Fresh stock at the counter.", "Good value for daily use.", "Popular with students and offices.", "Neatly packed for the new term."];
    while (acc.products.length < 60) {
      const picked = rng.pick(items);
      const brand = rng.pick(brands);
      const status = pickStatus(rng);
      const attrs = { pack_size: picked.pack };
      if (picked.pages) attrs.pages = picked.pages;
      if (picked.ink) attrs.ink_colour = picked.ink;
      const fields = { name: `${brand} ${picked.item} ${picked.pack}`, brand, desc: rng.pick(descs), category: picked.cat, attrs };
      if (rng.chance(0.65)) fields._spec = rng.int(0, 11);
      acc.add(fields, status ? { price: rng.int(500, 200000) / 100, a: status } : null);
    }
    return {
      taxonomy: cloneDoc(STATIONERY_TAXONOMY),
      catalog: { schemaVersion: 1, products: acc.products },
      stock: { schemaVersion: 1, items: acc.items },
      imageSpecs: specs,
      businessId: "shree-stationery",
    };
  }
  throw new Error(`unknown site: ${siteName} (expected sunrise-kirana or shree-stationery)`);
}

export function minimalConfigDoc() {
  return { schemaVersion: 1, paths: { data: "/data/", imageOrigins: [] } };
}

// ---- Performance sets (step 3.4, 14.1): --count for s500/s5000/s10000
// with realistic text (varied vocabulary, a description on most records,
// roughly 400 B raw per catalogue record so size measurements are not
// flattered by repetition), and s10001 which the validator must reject
// (CR-05). Perf sets are generated into build/ and never committed.

const PERF_TAXONOMY = {
  schemaVersion: 1,
  categories: [
    { id: "staples", name: "Staples", parent: null, order: 10 },
    { id: "snacks", name: "Snacks", parent: null, order: 20 },
    { id: "biscuits", name: "Biscuits", parent: "snacks", order: 21 },
    { id: "namkeen", name: "Namkeen and chips", parent: "snacks", order: 22 },
    { id: "sweets", name: "Sweets", parent: null, order: 30 },
    { id: "beverages", name: "Beverages", parent: null, order: 40 },
    { id: "personal-care", name: "Personal care", parent: null, order: 50 },
    { id: "household", name: "Household", parent: null, order: 60 },
  ],
  attributeDefs: [
    { key: "pack_size", label: "Pack size", type: "text", showOnCard: true },
    { key: "veg", label: "Vegetarian", type: "bool" },
    { key: "shelf_life_days", label: "Shelf life", type: "number", unit: "days" },
  ],
};

const PERF_BRANDS = [
  "Harvest Gold", "Meena", "PureKart", "Annapurna", "FreshNest", "DailyBite", "Kesar", "Sunrise",
  "GreenLeaf", "Golden Grain", "Tulsi", "Malabar", "Coromandel", "Vazhikaatti", "Narmada", "Godavari",
  "Aahar", "Suguna", "Varsha", "Padma", "Kumkum", "Saptagiri", "Nilgiri", "Marigold",
];

const PERF_ITEMS = {
  staples: ["Toor Dal", "Basmati Rice", "Whole Wheat Atta", "Moong Dal", "Refined Sugar", "Iodised Salt", "Turmeric Powder", "Red Chilli Powder", "Flattened Rice", "Semolina Rava", "Coriander Powder", "Garam Masala"],
  biscuits: ["Glucose Biscuits", "Ginger Biscuits", "Cream Crackers", "Digestive Biscuits", "Chocolate Chip Cookies", "Oat Cookies", "Rusk Pack", "Tea Rusk"],
  namkeen: ["Salted Chips", "Masala Peanuts", "Roasted Makhana", "Spicy Mixture", "Banana Chips", "Aloo Bhujia", "Corn Rings", "Murukku Sticks"],
  sweets: ["Milk Toffee", "Kaju Katli", "Mysore Pak", "Jalebi Mix", "Assorted Toffees", "Coconut Barfi", "Til Chikki", "Fruit Jelly Cups"],
  beverages: ["Filter Coffee Powder", "Masala Tea Leaves", "Instant Coffee", "Green Tea Bags", "Malt Health Drink", "Lemon Juice Concentrate", "Cold Coffee Mix", "Herbal Tea Blend"],
  "personal-care": ["Bath Soap", "Herbal Shampoo", "Toothpaste", "Hand Wash Liquid", "Face Wash Gel", "Hair Oil", "Body Lotion", "Shaving Cream"],
  household: ["Dishwash Gel", "Floor Cleaner", "Detergent Powder", "Steel Scrub Pads", "Garbage Bags", "Mop Refill", "Air Freshener", "Glass Cleaner"],
};

const PERF_PACKS = ["100 g", "200 g", "250 g", "400 g", "500 g", "750 g", "1 kg", "2 kg", "90 ml", "200 ml", "500 ml", "1 L", "12 pc", "pack of 6"];

const PERF_DESC_OPENERS = [
  "A trusted everyday essential for family meals",
  "Carefully sourced and hygienically packed to keep freshness locked in from our shelves to your kitchen",
  "Popular across neighbourhood homes for its consistent quality and honest pricing",
  "Made with time-tested recipes that generations of home cooks rely on",
  "Sealed at peak freshness and checked twice before it reaches the store counter",
  "A staple that disappears quickly from shelves once word spreads about its taste",
];

const PERF_DESC_DETAILS = [
  "the pack reseals neatly so the contents stay crisp between uses",
  "it pairs well with both quick weekday cooking and slow weekend recipes",
  "our regulars reorder it whenever the monthly ration list is drawn up",
  "the texture and aroma hold up even after weeks in a kitchen shelf jar",
  "it is a sensible choice for families watching both flavour and value",
  "shopkeepers recommend it to anyone building a first pantry from scratch",
  "it keeps well in an airtight container away from moisture and sunlight",
  "children and grandparents alike reach for it without needing a second invitation",
];

export function perfLabel(count) {
  return `s${count}`;
}

export function buildPerfDataset(count, { seed = "perf" } = {}) {
  if (!Number.isInteger(count) || count < 1) throw new Error(`buildPerfDataset: count must be a positive integer, got ${count}`);
  const rng = createRng(`perf-${count}-${seed}`);
  const specs = placeholderSpecsForSite("sunrise-kirana");
  const categories = Object.keys(PERF_ITEMS);
  const products = [];
  const items = {};
  for (let i = 1; i <= count; i++) {
    const id = `p_${String(i).padStart(4, "0")}`;
    const category = rng.pick(categories);
    const itemIndex = rng.int(0, PERF_ITEMS[category].length - 1);
    const item = PERF_ITEMS[category][itemIndex];
    const brand = rng.pick(PERF_BRANDS);
    const pack = rng.pick(PERF_PACKS);
    const product = { id, name: `${brand} ${item} ${pack}`, brand, category, attrs: { pack_size: pack } };
    if (rng.chance(0.9)) {
      const sentences = [`${rng.pick(PERF_DESC_OPENERS)} — ${rng.pick(PERF_DESC_DETAILS)}.`, `${rng.pick(PERF_DESC_OPENERS)}.`];
      product.desc = sentences.join(" ");
    }
    if (["staples", "biscuits", "namkeen", "sweets", "beverages"].includes(category) && rng.chance(0.9)) {
      product.attrs.veg = rng.chance(0.92);
    }
    if (rng.chance(0.6)) product.attrs.shelf_life_days = rng.int(30, 720);
    if (rng.chance(0.08)) product.unit = rng.pick(["kg", "g", "ml", "pc", "dozen"]);
    if (rng.chance(0.1)) product.family = `fam_${category.replace("-", "_")}_${itemIndex}`;
    if (rng.chance(0.6)) product.image = { id: specs[rng.int(0, specs.length - 1)].id };
    products.push(product);
    const r = rng.next();
    const status = r < 0.85 ? "in" : r < 0.93 ? "low" : r < 0.98 ? "avail" : null;
    if (status) items[id] = { price: rng.int(100, 200000) / 100, a: status };
  }
  return {
    taxonomy: cloneDoc(PERF_TAXONOMY),
    catalog: { schemaVersion: 1, products },
    stock: { schemaVersion: 1, items },
    imageSpecs: specs,
    businessId: `perf-${perfLabel(count)}`,
  };
}

const SITE_NAMES = ["sunrise-kirana", "shree-stationery"];

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) throw new Error(`unexpected argument: ${arg}`);
    const key = arg.slice(2);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`missing value for --${key}`);
    i++;
    opts[key] = value;
  }
  return opts;
}

async function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    console.error(`gen-data: ${e.message}`);
    console.error("usage: node tools/gen-data.mjs --site <name> | --count <n> [--out <dir>] [--seed <n>] [--last-sync-at <iso>] [--published-at <iso>] [--dataset-version <n>] [--business-id <id>] [--currency <code>] [--tamper <hash|count|orphan>] [--staging <dir>]");
    process.exit(2);
  }
  let label;
  let dataset;
  let configBytes = null;
  let defaultOut;
  let defaultStaging;
  if (opts.count !== undefined) {
    const count = Number(opts.count);
    if (!Number.isInteger(count) || count < 1) {
      console.error(`gen-data: --count must be a positive integer, got ${opts.count}`);
      process.exit(2);
    }
    label = perfLabel(count);
    dataset = buildPerfDataset(count, { seed: opts.seed ?? "perf" });
    defaultOut = join(REPO_ROOT, "build", "perf", label);
    defaultStaging = join(REPO_ROOT, "build", "staging", label);
  } else if (opts.site && SITE_NAMES.includes(opts.site)) {
    label = opts.site;
    dataset = buildSiteDataset(label);
    const sourceConfig = join(REPO_ROOT, "sites", label, "config", "site.config.json");
    configBytes = existsSync(sourceConfig) ? readFileSync(sourceConfig) : null;
    defaultOut = join(REPO_ROOT, "sites", label);
    defaultStaging = join(REPO_ROOT, "build", "staging", label);
  } else {
    console.error("gen-data: exactly one mode is required: --site <sunrise-kirana|shree-stationery> or --count <n>");
    process.exit(2);
  }
  const destRoot = resolve(opts.out ?? defaultOut);
  const stagingRoot = resolve(opts.staging ?? defaultStaging);
  const site = label;
  try {
    const result = await generateFromDocs({
      destRoot,
      stagingRoot,
      taxonomy: dataset.taxonomy,
      catalog: dataset.catalog,
      stock: dataset.stock,
      imageSpecs: dataset.imageSpecs,
      businessId: opts["business-id"] ?? dataset.businessId,
      currency: opts.currency ?? "INR",
      lastSyncAt: opts["last-sync-at"] ?? DEFAULT_LAST_SYNC_AT,
      publishedAt: opts["published-at"],
      datasetVersion: opts["dataset-version"] !== undefined ? Number(opts["dataset-version"]) : undefined,
      tamper: opts.tamper ?? null,
      configBytes,
      configDoc: configBytes ? null : minimalConfigDoc(),
    });
    console.log(`gen-data: ${site} published to ${destRoot} (datasetVersion ${result.manifest.datasetVersion}, ${result.written.length} file(s) written)`);
  } catch (e) {
    console.error(`gen-data: FAILED for ${site}: ${e.message}`);
    console.error(`gen-data: candidate staging retained at ${stagingRoot}; destination untouched`);
    process.exit(1);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`gen-data: ${e.message}`);
    process.exit(1);
  });
}
