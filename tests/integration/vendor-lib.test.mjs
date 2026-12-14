import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as acorn from "acorn";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const vendorDir = join(repoRoot, "cms/src/vendor/minisearch");
const packageDir = join(repoRoot, "node_modules/minisearch");

const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
const lock = JSON.parse(readFileSync(join(repoRoot, "package-lock.json"), "utf8"));
const pinned = pkg.dependencies.minisearch;
const vendoredBytes = readFileSync(join(vendorDir, "minisearch.js"));
const packageBytes = readFileSync(join(packageDir, "dist/es/index.js"));
const vendoredSource = vendoredBytes.toString("utf8");

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

// The vendored file is never edited, so network loading is detected on the AST:
// bare fetch(), window/globalThis/self/global .fetch(), XMLHttpRequest, dynamic
// import() and import declarations. SearchableMap#fetch is a Map lookup, not a
// network API; the literal substring "fetch(" cannot be avoided without editing
// the byte-identical upstream file (recorded in docs/PROGRESS.md).
function findNetworkLoading(node, found = []) {
  if (!node || typeof node !== "object") return found;
  if (node.type === "ImportDeclaration") found.push("import declaration");
  if (node.type === "ImportExpression") found.push("dynamic import()");
  if (node.type === "Identifier" && node.name === "XMLHttpRequest") found.push("XMLHttpRequest");
  if (node.type === "Literal" && typeof node.value === "string" && /^(?:https?:)?\/\//.test(node.value)) {
    found.push(`absolute URL literal ${JSON.stringify(node.value)}`);
  }
  if (node.type === "CallExpression") {
    const callee = node.callee;
    if (callee.type === "Identifier" && callee.name === "fetch") found.push("bare fetch()");
    if (
      callee.type === "MemberExpression" &&
      !callee.computed &&
      callee.property.type === "Identifier" &&
      callee.property.name === "fetch" &&
      callee.object.type === "Identifier" &&
      ["window", "globalThis", "self", "global"].includes(callee.object.name)
    ) {
      found.push(`${callee.object.name}.fetch()`);
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "type") continue;
    if (Array.isArray(value)) for (const child of value) findNetworkLoading(child, found);
    else if (value && typeof value === "object") findNetworkLoading(value, found);
  }
  return found;
}

test("T-DEPS: dependencies is exactly the pinned minisearch, everything else is a devDependency", () => {
  assert.equal(pinned, "7.2.0");
  assert.deepEqual(pkg.dependencies, { minisearch: "7.2.0" });
  assert.deepEqual(pkg.devDependencies, {
    acorn: "8.19.0",
    ajv: "8.20.0",
    playwright: "1.66.0",
    sharp: "0.35.6",
  });
  for (const section of ["optionalDependencies", "peerDependencies", "bundledDependencies"]) {
    assert.equal(pkg[section], undefined, `${section} must be absent`);
  }
  const installed = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
  assert.equal(installed.name, "minisearch");
  assert.equal(installed.version, pinned, "installed version must equal the pin");
});

test("T-MINISEARCH: vendored file and licence are byte-identical to the installed package", () => {
  assert.ok(vendoredBytes.equals(packageBytes), "cms/src/vendor/minisearch/minisearch.js must be byte-identical");
  assert.equal(vendoredBytes.length, 78014);
  const vendoredLicence = readFileSync(join(vendorDir, "LICENSE.txt"));
  const packageLicence = readFileSync(join(packageDir, "LICENSE.txt"));
  assert.ok(vendoredLicence.equals(packageLicence), "LICENSE.txt must be present and byte-identical");
  assert.match(vendoredLicence.toString("utf8"), /Permission is hereby granted, free of charge/);
  assert.match(vendoredLicence.toString("utf8"), /THE SOFTWARE IS PROVIDED "AS IS"/);
});

test("T-MINISEARCH: SHA-256 and provenance fields verify against the lockfile", () => {
  const provenance = JSON.parse(readFileSync(join(vendorDir, "PROVENANCE.json"), "utf8"));
  assert.deepEqual(provenance, {
    name: "minisearch",
    version: pinned,
    source: "npm",
    file: "dist/es/index.js",
    sha256: sha256(vendoredBytes),
    packageIntegrity: lock.packages["node_modules/minisearch"].integrity,
  });
  assert.match(provenance.sha256, /^[0-9a-f]{64}$/);
  assert.match(provenance.packageIntegrity, /^sha512-[A-Za-z0-9+/]+=*$/);
});

test("T-MINISEARCH: vendored file parses as ES2020 with no imports and no network loading", () => {
  const ast = acorn.parse(vendoredSource, { ecmaVersion: 2020, sourceType: "module" });
  assert.ok(ast.body.length > 0);
  assert.deepEqual(findNetworkLoading(ast), []);
});

test("T-MINISEARCH: npm run vendor:lib regenerates byte-identical output", () => {
  const files = ["minisearch.js", "LICENSE.txt", "PROVENANCE.json"];
  const before = files.map((name) => readFileSync(join(vendorDir, name)));
  const result = spawnSync(process.execPath, [join(repoRoot, "tools/vendor-lib.mjs")], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /vendor:lib OK minisearch@7\.2\.0/);
  for (const [index, name] of files.entries()) {
    assert.ok(readFileSync(join(vendorDir, name)).equals(before[index]), `${name} must be unchanged`);
  }
});
