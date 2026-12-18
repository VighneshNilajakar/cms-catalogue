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

// ---- Minimal built-in seed (step 3.1). Step 3.2 replaces these builders
// with the full 60-product seed datasets plus the demo edge cases of 17.1.

const KIRANA_TAXONOMY = {
  schemaVersion: 1,
  categories: [
    { id: "staples", name: "Staples", parent: null, order: 10 },
    { id: "snacks", name: "Snacks", parent: null, order: 20 },
    { id: "biscuits", name: "Biscuits", parent: "snacks", order: 21 },
    { id: "namkeen", name: "Namkeen and chips", parent: "snacks", order: 22 },
    { id: "sweets", name: "Sweets", parent: null, order: 30 },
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
    { id: "notebooks", name: "Notebooks and paper", parent: null, order: 20 },
    { id: "art", name: "Art supplies", parent: null, order: 30 },
  ],
  attributeDefs: [
    { key: "pack_size", label: "Pack size", type: "text", showOnCard: true },
    { key: "pages", label: "Pages", type: "number" },
  ],
};

export function placeholderSpecsForSite(siteName) {
  void siteName;
  return [
    placeholderSpec({ letter: "S", bg: "#1b6e3c" }),
    placeholderSpec({ letter: "B", bg: "#2b6cb0" }),
    placeholderSpec({ letter: "N", bg: "#b7791f" }),
  ];
}

export function buildSiteDataset(siteName) {
  const specs = placeholderSpecsForSite(siteName);
  if (siteName === "sunrise-kirana") {
    const products = [
      { id: "p_0101", name: "Sunbite-G Glucose Biscuits", brand: "Sunbite", desc: "Classic glucose biscuits.", category: "biscuits", attrs: { pack_size: "56 g", veg: true, shelf_life_days: 180 }, image: { id: specs[1].id, alt: "Sunbite-G pack" } },
      { id: "p_0102", name: "Sunbite-G Glucose Biscuits", brand: "Sunbite", desc: "Classic glucose biscuits, family size.", category: "biscuits", attrs: { pack_size: "250 g", veg: true }, image: { id: specs[1].id } },
      { id: "p_0120", name: "Lena's Salted Chips", brand: "Lena's", category: "namkeen", attrs: { pack_size: "40 g", veg: true }, image: { id: specs[2].id } },
      { id: "p_0301", name: { en: "Jaggery (loose)", kn: "ಬೆಲ್ಲ (ಬಿಡಿ)", hi: "गुड़ (खुला)" }, category: "staples", unit: "kg", attrs: { veg: true } },
      { id: "p_0401", name: "Fresh Barfi (made to order)", desc: "Prepared fresh. Ask in the shop for the day's flavours.", category: "sweets", unit: "kg" },
    ];
    return {
      taxonomy: cloneDoc(KIRANA_TAXONOMY),
      catalog: { schemaVersion: 1, products },
      stock: {
        schemaVersion: 1,
        items: {
          p_0101: { price: 5, a: "in" },
          p_0102: { price: 20, a: "low" },
          p_0120: { price: 10, a: "in" },
          p_0301: { price: 62.5, a: "in" },
          p_0401: { price: 450, a: "avail" },
        },
      },
      imageSpecs: specs,
      businessId: "sunrise-kirana",
    };
  }
  if (siteName === "shree-stationery") {
    const products = [
      { id: "p_0101", name: "Shree Gel Pen Blue", brand: "Shree", desc: "Smooth gel pen, 0.7 mm.", category: "pens", attrs: { pack_size: "1 pc" }, image: { id: specs[0].id, alt: "Gel pen" } },
      { id: "p_0201", name: "A4 Ruled Notebook 200 pages", brand: "Shree", category: "notebooks", attrs: { pages: 200, pack_size: "A4" }, image: { id: specs[1].id } },
      { id: "p_0301", name: "Colour Pencils 12 shades", brand: "Shree", category: "art", attrs: { pack_size: "12 pc" } },
    ];
    return {
      taxonomy: cloneDoc(STATIONERY_TAXONOMY),
      catalog: { schemaVersion: 1, products },
      stock: {
        schemaVersion: 1,
        items: {
          p_0101: { price: 15, a: "in" },
          p_0201: { price: 85, a: "in" },
          p_0301: { price: 120, a: "low" },
        },
      },
      imageSpecs: specs,
      businessId: "shree-stationery",
    };
  }
  throw new Error(`unknown site: ${siteName} (expected sunrise-kirana or shree-stationery)`);
}

export function minimalConfigDoc() {
  return { schemaVersion: 1, paths: { data: "/data/", imageOrigins: [] } };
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
    console.error("usage: node tools/gen-data.mjs --site <name> [--out <dir>] [--seed <n>] [--last-sync-at <iso>] [--published-at <iso>] [--dataset-version <n>] [--business-id <id>] [--currency <code>] [--tamper <hash|count|orphan>] [--staging <dir>]");
    process.exit(2);
  }
  const site = opts.site;
  if (!site || !SITE_NAMES.includes(site)) {
    console.error("gen-data: --site is required and must be sunrise-kirana or shree-stationery");
    process.exit(2);
  }
  const dataset = buildSiteDataset(site);
  // The seed is accepted for CLI symmetry with the perf sets (3.4); the
  // built-in seed builders are fixed lists whose order the rng may shuffle
  // in later steps without changing the generated bytes (canonical sort).
  void createRng(opts.seed ?? site);
  const sourceConfig = join(REPO_ROOT, "sites", site, "config", "site.config.json");
  const configBytes = existsSync(sourceConfig) ? readFileSync(sourceConfig) : null;
  const destRoot = resolve(opts.out ?? join(REPO_ROOT, "sites", site));
  const stagingRoot = resolve(opts.staging ?? join(REPO_ROOT, "build", "staging", site));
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
