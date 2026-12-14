#!/usr/bin/env node
// Vendors the pinned MiniSearch distribution (Architecture.md 15.4, AD-08).
// Copies dist/es/index.js and LICENSE.txt from node_modules/minisearch to
// cms/src/vendor/minisearch/ and writes PROVENANCE.json (sha256 of the
// vendored file plus the package-lock integrity string).
// Run via: npm run vendor:lib

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256Hex } from "./lib/canonical.mjs";

const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

function fail(message) {
  console.error(`vendor:lib FAIL: ${message}`);
  process.exit(1);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function main() {
  const root = process.argv[2] ? resolve(process.argv[2]) : repoRoot;

  const pkg = readJson(join(root, "package.json"));
  const pinned = pkg.dependencies?.minisearch;
  if (typeof pinned !== "string" || !/^\d+\.\d+\.\d+$/.test(pinned)) {
    fail('package.json must pin an exact "dependencies.minisearch" version');
  }

  const packageDir = join(root, "node_modules", "minisearch");
  const installed = readJson(join(packageDir, "package.json"));
  if (installed.name !== "minisearch" || installed.version !== pinned) {
    fail(
      `installed minisearch ${installed.version ?? "<unknown>"} does not match pin ${pinned}; run npm install`,
    );
  }

  const lock = readJson(join(root, "package-lock.json"));
  const packageIntegrity = lock.packages?.["node_modules/minisearch"]?.integrity;
  if (typeof packageIntegrity !== "string" || packageIntegrity.length === 0) {
    fail('package-lock.json has no integrity for "node_modules/minisearch"');
  }

  const sourceFile = join(packageDir, "dist", "es", "index.js");
  const sourceBytes = readFileSync(sourceFile);
  const sha256 = sha256Hex(sourceBytes);

  const destDir = join(root, "cms", "src", "vendor", "minisearch");
  mkdirSync(destDir, { recursive: true });
  const destFile = join(destDir, "minisearch.js");
  const destLicense = join(destDir, "LICENSE.txt");
  copyFileSync(sourceFile, destFile);
  copyFileSync(join(packageDir, "LICENSE.txt"), destLicense);

  // Verify the copy immediately: AD-08 requires a byte-identical file.
  if (!readFileSync(destFile).equals(sourceBytes)) {
    fail(`byte-identical copy failed for ${destFile}`);
  }
  if (!readFileSync(destLicense).equals(readFileSync(join(packageDir, "LICENSE.txt")))) {
    fail(`byte-identical copy failed for ${destLicense}`);
  }

  const provenance = {
    name: "minisearch",
    version: pinned,
    source: "npm",
    file: "dist/es/index.js",
    sha256,
    packageIntegrity,
  };
  writeFileSync(join(destDir, "PROVENANCE.json"), JSON.stringify(provenance, null, 2) + "\n");

  console.log(
    `vendor:lib OK minisearch@${pinned} -> cms/src/vendor/minisearch (sha256 ${sha256})`,
  );
}

main();
