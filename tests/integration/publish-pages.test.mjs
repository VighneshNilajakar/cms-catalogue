import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const SCRIPT = join(REPO, "tools", "publish-pages.mjs");
const SITE_NAME = "sunrise-kirana";

function makeTemp(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function cleanup(dir) {
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

function copySiteToTempSitesRoot(siteName = SITE_NAME) {
  const root = makeTemp("cms-sitesroot-");
  const sitesDir = join(root, "sites");
  mkdirSync(sitesDir, { recursive: true });
  cpSync(join(REPO, "sites", siteName), join(sitesDir, siteName), { recursive: true });
  return { root, sitesDir, siteDir: join(sitesDir, siteName) };
}

function makeTarget() {
  const dir = makeTemp("cms-target-");
  mkdirSync(join(dir, ".git"), { recursive: true });
  return dir;
}

function run(args, opts = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: REPO,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
}

function walkFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return out;
}

function snapshotFiles(dir, { excludeGit = true } = {}) {
  const map = new Map();
  for (const f of walkFiles(dir)) {
    const rel = relative(dir, f).split("\\").join("/");
    if (excludeGit && (rel === ".git" || rel.startsWith(".git/"))) continue;
    map.set(rel, readFileSync(f));
  }
  return map;
}

function assertSnapshotsEqual(actual, expected, label) {
  assert.deepEqual([...actual.keys()].sort(), [...expected.keys()].sort(), `${label}: file list differs`);
  for (const key of actual.keys()) {
    assert.equal(actual.get(key).equals(expected.get(key)), true, `${label}: bytes differ for ${key}`);
  }
}

function siteManagedSnapshot(siteDir) {
  // The managed set the publisher copies (excludes .gitkeep).
  const managedTop = new Set(["index.html", "assets", "cms", "config", "data", "img", ".nojekyll"]);
  const map = new Map();
  for (const f of walkFiles(siteDir)) {
    const rel = relative(siteDir, f).split("\\").join("/");
    const top = rel.split("/")[0];
    if (!managedTop.has(top)) continue;
    if (basename(f) === ".gitkeep") continue;
    map.set(rel, readFileSync(f));
  }
  return map;
}

test("publish-pages: copies a fresh site into an empty temp git-like dir (byte-identical)", () => {
  const sites = copySiteToTempSitesRoot();
  const target = makeTarget();
  try {
    const r = run(["--site", SITE_NAME, "--target", target, "--sites-root", sites.sitesDir]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /copied \d+, unchanged 0, deleted 0, kept 0/);
    assert.match(r.stdout, /Next commands \(run in the target repo\):/);
    assert.match(r.stdout, /git add -A/);
    assert.match(r.stdout, /git commit -m /);
    assert.match(r.stdout, /git push/);

    const result = snapshotFiles(target);
    const expected = siteManagedSnapshot(sites.siteDir);
    assertSnapshotsEqual(result, expected, "fresh copy");
    assert.equal(existsSync(join(target, ".git")), true);
  } finally {
    cleanup(sites.root);
    cleanup(target);
  }
});

test("publish-pages: second run leaves everything unchanged and writes nothing", () => {
  const sites = copySiteToTempSitesRoot();
  const target = makeTarget();
  try {
    const first = run(["--site", SITE_NAME, "--target", target, "--sites-root", sites.sitesDir]);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const before = snapshotFiles(target);

    const second = run(["--site", SITE_NAME, "--target", target, "--sites-root", sites.sitesDir]);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.match(second.stdout, /copied 0, unchanged \d+, deleted 0, kept \d+/);
    const after = snapshotFiles(target);
    assertSnapshotsEqual(after, before, "second run unchanged");
  } finally {
    cleanup(sites.root);
    cleanup(target);
  }
});

test("publish-pages: regenerated data deletes old hashed data file, copies new; preserves .git/CNAME/README.md", () => {
  const sites = copySiteToTempSitesRoot();
  const target = makeTarget();
  try {
    const first = run(["--site", SITE_NAME, "--target", target, "--sites-root", sites.sitesDir]);
    assert.equal(first.status, 0, first.stdout + first.stderr);

    // Files that must survive untouched.
    writeFileSync(join(target, "CNAME"), "shop.example.com\n");
    writeFileSync(join(target, "README.md"), "# pages repo\n");
    mkdirSync(join(target, ".github", "workflows"), { recursive: true });
    writeFileSync(join(target, ".github", "workflows", "noop.yml"), "name: noop\n");
    writeFileSync(join(target, ".git", "HEAD"), "ref: refs/heads/main\n");

    // Simulate regenerated data: change the manifest to point at a new catalog file.
    const manifestPath = join(sites.siteDir, "data", "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const oldCatalogPath = manifest.files.catalog.path;
    const oldCatalogAbs = join(sites.siteDir, "data", oldCatalogPath);
    const oldCatalog = JSON.parse(readFileSync(oldCatalogAbs, "utf8"));

    // Produce a genuinely different (but schema-valid) catalog so the hash/name changes.
    const newCatalog = structuredClone(oldCatalog);
    newCatalog.products[0].name = `${newCatalog.products[0].name} refreshed`;
    const newCatalogBytes = Buffer.from(JSON.stringify(newCatalog));
    const hash8 = createHash("sha256").update(newCatalogBytes).digest("hex").slice(0, 8);
    const newCatalogName = `catalog.${hash8}.json`;
    assert.notEqual(newCatalogName, oldCatalogPath);
    const newCatalogAbs = join(sites.siteDir, "data", newCatalogName);
    writeFileSync(newCatalogAbs, newCatalogBytes);
    manifest.files.catalog.path = newCatalogName;
    manifest.files.catalog.count = newCatalog.products.length;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    rmSync(oldCatalogAbs);

    const second = run(["--site", SITE_NAME, "--target", target, "--sites-root", sites.sitesDir]);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.match(second.stdout, new RegExp(`DELETE .*${oldCatalogPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    assert.match(second.stdout, new RegExp(`COPY .*${newCatalogName}`));

    assert.equal(existsSync(join(target, "data", oldCatalogPath)), false, "old hashed data file deleted");
    assert.equal(existsSync(join(target, "data", newCatalogName)), true, "new catalog copied");
    assert.equal(readFileSync(join(target, "CNAME"), "utf8"), "shop.example.com\n");
    assert.equal(readFileSync(join(target, "README.md"), "utf8"), "# pages repo\n");
    assert.equal(readFileSync(join(target, ".github", "workflows", "noop.yml"), "utf8"), "name: noop\n");
    assert.equal(readFileSync(join(target, ".git", "HEAD"), "utf8"), "ref: refs/heads/main\n");
  } finally {
    cleanup(sites.root);
    cleanup(target);
  }
});

test("publish-pages: --dry-run changes nothing", () => {
  const sites = copySiteToTempSitesRoot();
  const target = makeTarget();
  try {
    writeFileSync(join(target, "CNAME"), "keep.me\n");
    const before = snapshotFiles(target);
    const r = run(["--site", SITE_NAME, "--target", target, "--sites-root", sites.sitesDir, "--dry-run"]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /DRY RUN summary:/);
    assert.match(r.stdout, /WOULD COPY/);
    const after = snapshotFiles(target);
    assertSnapshotsEqual(after, before, "dry-run wrote nothing");
  } finally {
    cleanup(sites.root);
    cleanup(target);
  }
});

test("publish-pages: --prune-images deletes only unreferenced images; without it they are kept and listed", () => {
  const sites = copySiteToTempSitesRoot();
  const target = makeTarget();
  try {
    const first = run(["--site", SITE_NAME, "--target", target, "--sites-root", sites.sitesDir]);
    assert.equal(first.status, 0, first.stdout + first.stderr);

    // Add an unreferenced webp to both target and (source manifest/catalog context stays same).
    // The image id must be 16 hex chars before first underscore.
    const orphanName = "deadbeefdeadbeef_800.webp";
    writeFileSync(join(target, "img", orphanName), "fake-webp");

    const without = run(["--site", SITE_NAME, "--target", target, "--sites-root", sites.sitesDir]);
    assert.equal(without.status, 0, without.stdout + without.stderr);
    assert.match(without.stdout, /Unreferenced images \(kept\):/);
    assert.match(without.stdout, new RegExp(`KEEP .*${orphanName}`));
    assert.equal(existsSync(join(target, "img", orphanName)), true, "orphan kept without --prune-images");

    const withPrune = run(["--site", SITE_NAME, "--target", target, "--sites-root", sites.sitesDir, "--prune-images"]);
    assert.equal(withPrune.status, 0, withPrune.stdout + withPrune.stderr);
    assert.match(withPrune.stdout, new RegExp(`DELETE .*${orphanName}`));
    assert.equal(existsSync(join(target, "img", orphanName)), false, "orphan deleted with --prune-images");
  } finally {
    cleanup(sites.root);
    cleanup(target);
  }
});

test("publish-pages: refuses target without .git, target equal to repo, target inside repo, target equal to site folder, unknown site", () => {
  const sites = copySiteToTempSitesRoot();
  const noGit = makeTemp("cms-nogit-");
  try {
    const r1 = run(["--site", SITE_NAME, "--target", noGit, "--sites-root", sites.sitesDir]);
    assert.equal(r1.status, 3, r1.stdout + r1.stderr);
    assert.match(r1.stderr, /SAFETY REFUSAL/);
    assert.match(r1.stderr, /\.git/);

    const r2 = run(["--site", SITE_NAME, "--target", REPO, "--sites-root", sites.sitesDir]);
    assert.equal(r2.status, 3, r2.stdout + r2.stderr);
    assert.match(r2.stderr, /SAFETY REFUSAL/);

    // target inside the repo
    const inside = join(REPO, "build", "tmp-publish-target"); // inside repo (even if not existing, safety checks existence first - so make it)
    mkdirSync(inside, { recursive: true });
    mkdirSync(join(inside, ".git"), { recursive: true });
    try {
      const r3 = run(["--site", SITE_NAME, "--target", inside, "--sites-root", sites.sitesDir]);
      assert.equal(r3.status, 3, r3.stdout + r3.stderr);
      assert.match(r3.stderr, /SAFETY REFUSAL/);
    } finally {
      rmSync(inside, { recursive: true, force: true });
    }

    const r4 = run(["--site", SITE_NAME, "--target", sites.siteDir, "--sites-root", sites.sitesDir]);
    assert.equal(r4.status, 3, r4.stdout + r4.stderr);
    assert.match(r4.stderr, /SAFETY REFUSAL/);

    const r5 = run(["--site", "nope", "--target", noGit, "--sites-root", sites.sitesDir]);
    assert.equal(r5.status, 4, r5.stdout + r5.stderr);
    assert.match(r5.stderr, /unknown site/);
  } finally {
    cleanup(sites.root);
    cleanup(noGit);
  }
});

test("publish-pages: pre-check failure (corrupt manifest in a temp copy) exits 2 and writes nothing", () => {
  const sites = copySiteToTempSitesRoot();
  const target = makeTarget();
  try {
    // Make manifest corrupt in the temp site copy.
    writeFileSync(join(sites.siteDir, "data", "manifest.json"), "{not json\n");
    const before = snapshotFiles(target);
    const r = run(["--site", SITE_NAME, "--target", target, "--sites-root", sites.sitesDir]);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /PRE-CHECK FAILED/);
    const after = snapshotFiles(target);
    assertSnapshotsEqual(after, before, "pre-check failure wrote nothing");
  } finally {
    cleanup(sites.root);
    cleanup(target);
  }
});
