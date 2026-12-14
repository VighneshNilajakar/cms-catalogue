#!/usr/bin/env node
// L1 pre-publication validator (Architecture.md 6.11, 6.12, 6.3.1).
// Usage: node tools/validate.mjs <siteRoot>
//   <siteRoot> is a site-root-shaped directory: data/manifest.json with the
//   hashed data files it references and img/, plus config/site.config.json
//   when present. Validates the WHOLE snapshot as one set (schemas for
//   config/manifest/taxonomy/catalog/stock, hash-in-filename, CR-01..CR-13,
//   image-file existence). Exit 0 = valid (warnings allowed), 1 = errors,
//   2 = usage/IO problems.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import { checkCrossFileRules } from "./lib/crossfile.mjs";

const rootArg = process.argv[2];
if (!rootArg) {
  console.error("usage: node tools/validate.mjs <siteRoot>");
  process.exit(2);
}
const root = resolve(rootArg);
if (!existsSync(root)) {
  console.error(`validate: site root not found: ${root}`);
  process.exit(2);
}

const schemasDir = join(fileURLToPath(new URL(".", import.meta.url)), "..", "schemas");
function loadSchema(name) {
  return JSON.parse(readFileSync(join(schemasDir, name), "utf8"));
}
const ajv = new Ajv2020({ strict: true, allErrors: true });
ajv.addSchema(loadSchema("common.v1.json"));
const validators = {
  siteConfig: ajv.compile(loadSchema("site-config.v1.json")),
  manifest: ajv.compile(loadSchema("manifest.v1.json")),
  taxonomy: ajv.compile(loadSchema("taxonomy.v1.json")),
  catalog: ajv.compile(loadSchema("catalog.v1.json")),
  stock: ajv.compile(loadSchema("stock.v1.json")),
};

const issues = [];
const err = (rule, file, message) => issues.push({ rule, severity: "error", file, message });

function loadJsonFile(absPath, relLabel) {
  if (!existsSync(absPath)) return { missing: true, bytes: null, doc: null };
  const bytes = readFileSync(absPath);
  try {
    return { missing: false, bytes, doc: JSON.parse(bytes.toString("utf8")) };
  } catch (e) {
    err("PARSE", relLabel, `invalid JSON: ${e.message}`);
    return { missing: false, bytes, doc: null };
  }
}

function schemaCheck(validate, doc, relLabel) {
  if (!doc) return;
  if (!validate(doc)) {
    for (const e of validate.errors ?? []) {
      err("SCHEMA", relLabel, `${e.instancePath || "/"} ${e.message} [${e.keyword}]`);
    }
  }
}

// Optional config (validated when present).
const configPath = join(root, "config", "site.config.json");
if (existsSync(configPath)) {
  const config = loadJsonFile(configPath, "config/site.config.json");
  schemaCheck(validators.siteConfig, config.doc, "config/site.config.json");
}

// Manifest (required).
const manifest = loadJsonFile(join(root, "data", "manifest.json"), "data/manifest.json");
if (manifest.missing) {
  err("MANIFEST", "data/manifest.json", "manifest.json is missing");
  report();
}
schemaCheck(validators.manifest, manifest.doc, "data/manifest.json");

// Referenced data files (basename only: manifest paths are file names).
const fileBytes = new Map();
const docs = { taxonomy: null, catalog: null, stock: null };
const fileNames = { manifest: "data/manifest.json" };
for (const kind of ["taxonomy", "catalog", "stock"]) {
  const path = manifest.doc?.files?.[kind]?.path;
  if (typeof path !== "string") continue;
  const name = basename(path);
  const absPath = join(root, "data", name);
  fileNames[kind] = `data/${name}`;
  if (!existsSync(absPath)) continue; // CR-01 reports the absence.
  const bytes = readFileSync(absPath);
  fileBytes.set(path, bytes);
  const loaded = loadJsonFile(absPath, `data/${name}`);
  docs[kind] = loaded.doc;
  if (loaded.doc) schemaCheck(validators[kind], loaded.doc, `data/${name}`);
}

const imgDir = join(root, "img");
const imgFiles = new Set(existsSync(imgDir) ? readdirSync(imgDir) : []);
const imageExists = (name) => imgFiles.has(name);

issues.push(...checkCrossFileRules({
  manifest: manifest.doc,
  taxonomy: docs.taxonomy,
  catalog: docs.catalog,
  stock: docs.stock,
  fileBytes,
  imageExists,
  fileNames,
}));

report();

function report() {
  let errors = 0;
  let warnings = 0;
  for (const issue of issues) {
    if (issue.severity === "warning") warnings += 1; else errors += 1;
    console.log(`${issue.severity === "warning" ? "WARNING" : "ERROR"} ${issue.file} ${issue.rule}: ${issue.message}`);
  }
  if (errors > 0) {
    console.log(`validate: FAIL (${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"})`);
    process.exit(1);
  }
  console.log(`validate: OK (0 errors, ${warnings} warning${warnings === 1 ? "" : "s"})`);
  process.exit(0);
}
