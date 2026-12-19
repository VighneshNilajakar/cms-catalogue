import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCms } from "../../tools/build-cms.mjs";
import { vendorSite } from "../../tools/vendor.mjs";
import { checkVendor } from "../../tools/check-vendor.mjs";

const REPO = resolve(fileURLToPath(new URL("../..", import.meta.url)));

function makeTempRoot() {
  const root = mkdtempSync(join(tmpdir(), "cms-vendor-"));
  mkdirSync(join(root, "cms"), { recursive: true });
  mkdirSync(join(root, "tools", "lib"), { recursive: true });
  cpSync(join(REPO, "cms", "src"), join(root, "cms", "src"), { recursive: true });
  cpSync(join(REPO, "cms", "VERSION"), join(root, "cms", "VERSION"));
  cpSync(join(REPO, "tools", "lint-source.mjs"), join(root, "tools", "lint-source.mjs"));
  cpSync(join(REPO, "tools", "lint-css.mjs"), join(root, "tools", "lint-css.mjs"));
  cpSync(join(REPO, "tools", "lib", "canonical.mjs"), join(root, "tools", "lib", "canonical.mjs"));
  mkdirSync(join(root, "sites", "demo", "config"), { recursive: true });
  writeFileSync(join(root, "sites", "demo", "config", "site.config.json"), "{}\n");
  return root;
}

test("T-VENDOR: build copies src unchanged, writes VERSION and FILES.sha256, vendor/check pass", () => {
  const root = makeTempRoot();
  try {
    const result = buildCms(root);
    assert.equal(result.version, readFileSync(join(REPO, "cms", "VERSION"), "utf8").trim());

    // dist contains a byte-identical copy of src plus VERSION and FILES.sha256.
    const srcApp = readFileSync(join(root, "cms", "src", "app.js"));
    const distApp = readFileSync(join(root, "cms", "dist", "app.js"));
    assert.equal(Buffer.compare(srcApp, distApp), 0);

    const vendorSrc = readFileSync(join(root, "cms", "src", "vendor", "minisearch", "minisearch.js"));
    const vendorDist = readFileSync(join(root, "cms", "dist", "vendor", "minisearch", "minisearch.js"));
    assert.equal(Buffer.compare(vendorSrc, vendorDist), 0);

    const distVersion = readFileSync(join(root, "cms", "dist", "VERSION"), "utf8");
    assert.equal(distVersion, result.version + "\n");

    const shaLines = readFileSync(join(root, "cms", "dist", "FILES.sha256"), "utf8").trim().split(/\r?\n/);
    assert.ok(shaLines.length > 5);
    assert.ok(shaLines.some((l) => l.endsWith("  vendor/minisearch/minisearch.js")));
    assert.ok(shaLines.some((l) => l.endsWith("  VERSION")));
    assert.ok(!shaLines.some((l) => l.endsWith("  FILES.sha256")));

    // vendor then check passes
    vendorSite(root, join(root, "sites", "demo"));
    const ok = checkVendor(root);
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.errors, []);

    // a single differing byte fails check-vendor
    const vendored = join(root, "sites", "demo", "cms", "app.js");
    const bytes = readFileSync(vendored);
    bytes[0] = bytes[0] === 65 ? 66 : 65;
    writeFileSync(vendored, bytes);
    const bad = checkVendor(root);
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.some((e) => e.includes("differs") && e.includes("app.js")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("T-VENDOR: real repo dist is vendored into both demo sites (check-vendor passes)", () => {
  const result = checkVendor(REPO);
  assert.equal(result.ok, true, result.errors.join("\n"));
  assert.ok(result.sitesChecked >= 2);
});

test("T-VENDOR: a stale cms/dist (src edited, build not re-run) fails check-vendor", () => {
  const root = makeTempRoot();
  try {
    buildCms(root);
    vendorSite(root, join(root, "sites", "demo"));
    assert.equal(checkVendor(root).ok, true);

    // Edit a source file without rebuilding: dist and vendored copies still agree with each other,
    // but dist no longer matches src, so the check must fail.
    const srcFile = join(root, "cms", "src", "core", "state.js");
    writeFileSync(srcFile, readFileSync(srcFile, "utf8") + "\n// edited after build\n");
    const stale = checkVendor(root);
    assert.equal(stale.ok, false);
    assert.ok(stale.errors.some((e) => e.includes("stale") && e.includes("core/state.js")), stale.errors.join("\n"));

    // Rebuilding and re-vendoring clears it.
    buildCms(root);
    vendorSite(root, join(root, "sites", "demo"));
    assert.equal(checkVendor(root).ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
