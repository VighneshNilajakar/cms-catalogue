#!/usr/bin/env node
// Publishes a built site folder from this repo to a separate GitHub Pages repo folder.
// Read-only checks run first; only managed files are copied/pruned; .git/CNAME/README*/.github are never touched.
// Usage:
//   node tools/publish-pages.mjs --site <sunrise-kirana|shree-stationery> --target <dir> [--dry-run] [--prune-images]
//   --sites-root <dir>  (tests only; default: this repo's sites/)
// Exit codes: 0 ok, 2 pre-check failed, 3 safety refusal, 4 usage error.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DEFAULT_SITES_ROOT = join(REPO_ROOT, "sites");
const ALLOWED_SITES = new Set(["sunrise-kirana", "shree-stationery"]);
// Managed top-level entries under a site folder.
const MANAGED_TOP = ["index.html", "assets", "cms", "config", "data", "img", ".nojekyll"];

function usageError(msg) {
  console.error(`publish-pages: ${msg}`);
  console.error(
    "usage: node tools/publish-pages.mjs --site <sunrise-kirana|shree-stationery> --target <dir> [--dry-run] [--prune-images]",
  );
  process.exit(4);
}

function safetyRefusal(msg) {
  console.error(`publish-pages: SAFETY REFUSAL: ${msg}`);
  process.exit(3);
}

function precheckFailed(msg) {
  console.error(`publish-pages: PRE-CHECK FAILED: ${msg}`);
  process.exit(2);
}

function parseArgs(argv) {
  const args = {
    site: null,
    target: null,
    dryRun: false,
    pruneImages: false,
    sitesRoot: DEFAULT_SITES_ROOT,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--site") {
      args.site = argv[++i];
      if (!args.site) usageError("--site requires a value");
    } else if (a === "--target") {
      args.target = argv[++i];
      if (!args.target) usageError("--target requires a value");
    } else if (a === "--sites-root") {
      args.sitesRoot = argv[++i];
      if (!args.sitesRoot) usageError("--sites-root requires a value");
    } else if (a === "--dry-run") {
      args.dryRun = true;
    } else if (a === "--prune-images") {
      args.pruneImages = true;
    } else if (a === "--help" || a === "-h") {
      console.log(
        "usage: node tools/publish-pages.mjs --site <sunrise-kirana|shree-stationery> --target <dir> [--dry-run] [--prune-images]",
      );
      process.exit(0);
    } else {
      usageError(`unknown argument: ${a}`);
    }
  }
  if (!args.site) usageError("--site is required");
  if (!args.target) usageError("--target is required");
  if (!ALLOWED_SITES.has(args.site)) usageError(`unknown site: ${args.site}`);
  args.sitesRoot = resolve(args.sitesRoot);
  args.target = resolve(args.target);
  args.siteDir = join(args.sitesRoot, args.site);
  return args;
}

function isWin() {
  return process.platform === "win32";
}

function normForCompare(p) {
  const resolved = resolve(p);
  // Normalise case on Windows for comparisons.
  return isWin() ? resolved.toLowerCase() : resolved;
}

function samePath(a, b) {
  return normForCompare(a) === normForCompare(b);
}

function insideDir(child, parentDir) {
  // true if child is the same as parentDir or strictly inside it.
  const rel = relative(resolve(parentDir), resolve(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function assertInsideTarget(target, candidate) {
  const rel = relative(resolve(target), resolve(candidate));
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    safetyRefusal(`refusing to write outside target: ${candidate}`);
  }
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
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

function listManagedSourceFiles(siteDir) {
  const files = [];
  for (const name of MANAGED_TOP) {
    const src = join(siteDir, name);
    if (!existsSync(src)) continue;
    const st = statSync(src);
    if (st.isDirectory()) {
      for (const f of walkFiles(src)) {
        if (basename(f) === ".gitkeep") continue;
        files.push({ src: f, rel: relative(siteDir, f) });
      }
    } else if (st.isFile()) {
      if (basename(src) === ".gitkeep") continue;
      files.push({ src, rel: name });
    }
  }
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return files;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function getManifestReferencedDataFiles(siteDir) {
  const manifest = readJson(join(siteDir, "data", "manifest.json"));
  const names = new Set(["manifest.json"]);
  const files = manifest && manifest.files ? manifest.files : {};
  for (const kind of ["taxonomy", "catalog", "stock"]) {
    const p = files[kind] && files[kind].path;
    if (typeof p === "string" && p.length > 0) names.add(basename(p));
  }
  return names;
}

function getReferencedImageIds(siteDir) {
  const manifest = readJson(join(siteDir, "data", "manifest.json"));
  const catalogPath = basename(manifest.files.catalog.path);
  const catalog = readJson(join(siteDir, "data", catalogPath));
  const ids = new Set();
  for (const p of catalog.products || []) {
    const id = p && p.image && p.image.id;
    if (typeof id === "string" && id.length > 0) ids.add(id);
  }
  return ids;
}

function ensureSafeTarget(target, repoRoot, siteDir) {
  if (!existsSync(target)) safetyRefusal(`target does not exist: ${target}`);
  const st = statSync(target);
  if (!st.isDirectory()) safetyRefusal(`target is not a directory: ${target}`);
  if (!existsSync(join(target, ".git"))) safetyRefusal(`target has no .git entry: ${target}`);
  if (samePath(target, repoRoot)) safetyRefusal("target must not be this repo");
  // "inside it" (the repo): target must not be inside the repo.
  if (!samePath(target, repoRoot) && insideDir(target, repoRoot)) {
    safetyRefusal("target must not be inside this repo");
  }
  if (samePath(target, siteDir)) safetyRefusal("target must not be the site folder itself");
}

function runPrechecks(siteDir, repoRoot) {
  const validate = spawnSync(process.execPath, [join(repoRoot, "tools", "validate.mjs"), siteDir], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (validate.status !== 0) {
    const out = `${validate.stdout || ""}${validate.stderr || ""}`.trim();
    precheckFailed(`validate failed for ${siteDir}${out ? `\n${out}` : ""}`);
  }
  const checkVendor = spawnSync(process.execPath, [join(repoRoot, "tools", "check-vendor.mjs")], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (checkVendor.status !== 0) {
    const out = `${checkVendor.stdout || ""}${checkVendor.stderr || ""}`.trim();
    precheckFailed(`check-vendor failed${out ? `\n${out}` : ""}`);
  }
}

function planCopy(siteDir, target) {
  const managed = listManagedSourceFiles(siteDir);
  const toCopy = [];
  let unchanged = 0;
  for (const item of managed) {
    const dest = join(target, item.rel);
    assertInsideTarget(target, dest);
    let same = false;
    if (existsSync(dest) && statSync(dest).isFile()) {
      // Compare by sha256 as specified.
      same = sha256File(item.src) === sha256File(dest);
    }
    if (same) {
      unchanged++;
    } else {
      toCopy.push({ ...item, dest });
    }
  }
  return { toCopy, unchanged };
}

function planPruneData(siteDir, target) {
  const deletions = [];
  const targetData = join(target, "data");
  if (!existsSync(targetData) || !statSync(targetData).isDirectory()) return deletions;
  const referenced = getManifestReferencedDataFiles(siteDir);
  for (const entry of readdirSync(targetData, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    if (!name.endsWith(".json")) continue;
    if (name === "manifest.json") continue;
    if (referenced.has(name)) continue;
    const full = join(targetData, name);
    assertInsideTarget(target, full);
    deletions.push({ path: full, rel: relative(target, full), reason: "unreferenced data file" });
  }
  deletions.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return deletions;
}

function planPruneCms(siteDir, target) {
  const deletions = [];
  const targetCms = join(target, "cms");
  const sourceCms = join(siteDir, "cms");
  if (!existsSync(targetCms) || !statSync(targetCms).isDirectory()) return deletions;
  const sourceFiles = new Set();
  if (existsSync(sourceCms) && statSync(sourceCms).isDirectory()) {
    for (const f of walkFiles(sourceCms)) {
      if (basename(f) === ".gitkeep") continue;
      sourceFiles.add(relative(sourceCms, f));
    }
  }
  for (const f of walkFiles(targetCms)) {
    const relInCms = relative(targetCms, f);
    if (sourceFiles.has(relInCms)) continue;
    const full = f;
    assertInsideTarget(target, full);
    deletions.push({ path: full, rel: relative(target, full), reason: "stale cms file" });
  }
  deletions.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return deletions;
}

function planUnreferencedImages(siteDir, target) {
  const unreferenced = [];
  const targetImg = join(target, "img");
  if (!existsSync(targetImg) || !statSync(targetImg).isDirectory()) return unreferenced;
  const referencedIds = getReferencedImageIds(siteDir);
  for (const entry of readdirSync(targetImg, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    if (!name.endsWith(".webp")) continue;
    const underscore = name.indexOf("_");
    if (underscore <= 0) continue;
    const imageId = name.slice(0, underscore);
    if (!/^[0-9a-f]{16}$/.test(imageId)) continue;
    if (referencedIds.has(imageId)) continue;
    const full = join(targetImg, name);
    assertInsideTarget(target, full);
    unreferenced.push({ path: full, rel: relative(target, full), reason: "unreferenced image", imageId });
  }
  unreferenced.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return unreferenced;
}

function removeEmptyDirs(root) {
  if (!existsSync(root) || !statSync(root).isDirectory()) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory()) removeEmptyDirs(join(root, entry.name));
  }
  // only remove if empty (and never remove root itself)
  const remaining = readdirSync(root);
  if (remaining.length === 0) {
    // caller decides whether to remove; handled per case
  }
}

function cleanupEmptyDirsUnder(base, target) {
  // remove empty dirs under base (but not base itself), bottom-up; never touch outside target.
  if (!existsSync(base) || !statSync(base).isDirectory()) return;
  const entries = readdirSync(base, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) cleanupEmptyDirsUnder(join(base, entry.name), target);
  }
  if (!samePath(base, target)) {
    const remaining = readdirSync(base);
    if (remaining.length === 0) {
      assertInsideTarget(target, base);
      rmSync(base, { recursive: false });
    }
  }
}

function executeCopy(toCopy, target, dryRun) {
  for (const item of toCopy) {
    assertInsideTarget(target, item.dest);
    console.log(`${dryRun ? "WOULD COPY" : "COPY"} ${item.rel}`);
    if (!dryRun) {
      mkdirSync(dirname(item.dest), { recursive: true });
      copyFileSync(item.src, item.dest);
    }
  }
}

function executeDeletes(deletions, target, dryRun, label) {
  for (const item of deletions) {
    assertInsideTarget(target, item.path);
    console.log(`${dryRun ? "WOULD DELETE" : "DELETE"} ${item.rel}${label ? ` (${label})` : ""}`);
    if (!dryRun) {
      rmSync(item.path, { force: false });
    }
  }
}

function formatSummary({ copied, unchanged, deleted, kept, dryRun }) {
  const prefix = dryRun ? "DRY RUN summary" : "Summary";
  return `${prefix}: copied ${copied}, unchanged ${unchanged}, deleted ${deleted}, kept ${kept}`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const { site, target, dryRun, pruneImages, sitesRoot, siteDir } = args;

  // Validate site dir exists.
  if (!existsSync(siteDir) || !statSync(siteDir).isDirectory()) {
    usageError(`site folder not found: ${siteDir}`);
  }

  // Read-only pre-checks first (spec step 1).
  runPrechecks(siteDir, REPO_ROOT);

  // Safety checks before any writes (spec step 2).
  ensureSafeTarget(target, REPO_ROOT, siteDir);

  // Plan.
  const { toCopy, unchanged } = planCopy(siteDir, target);
  const dataDeletions = planPruneData(siteDir, target);
  const cmsDeletions = planPruneCms(siteDir, target);
  const unreferencedImages = planUnreferencedImages(siteDir, target);
  const imageDeletions = pruneImages ? unreferencedImages : [];
  const keptUnreferencedImages = pruneImages ? [] : unreferencedImages;

  // Output plan.
  console.log(`Site: ${site}`);
  console.log(`Source: ${siteDir}`);
  console.log(`Target: ${target}`);
  console.log(`Mode: ${dryRun ? "dry-run" : "publish"}${pruneImages ? " (prune-images)" : ""}`);
  console.log("");

  if (toCopy.length === 0) {
    console.log("Files to copy: (none)");
  } else {
    console.log("Files to copy:");
    for (const item of toCopy) console.log(`  ${dryRun ? "WOULD COPY" : "COPY"} ${item.rel}`);
  }

  const allDeletions = [...dataDeletions, ...cmsDeletions, ...imageDeletions];
  if (allDeletions.length === 0) {
    console.log("Files to delete: (none)");
  } else {
    console.log("Files to delete:");
    for (const item of dataDeletions) console.log(`  ${dryRun ? "WOULD DELETE" : "DELETE"} ${item.rel}`);
    for (const item of cmsDeletions) console.log(`  ${dryRun ? "WOULD DELETE" : "DELETE"} ${item.rel}`);
    for (const item of imageDeletions) console.log(`  ${dryRun ? "WOULD DELETE" : "DELETE"} ${item.rel}`);
  }

  if (keptUnreferencedImages.length === 0) {
    console.log("Unreferenced images (kept): (none)");
  } else {
    console.log("Unreferenced images (kept):");
    for (const item of keptUnreferencedImages) console.log(`  KEEP ${item.rel}`);
  }

  // Execute.
  if (!dryRun) {
    for (const item of toCopy) {
      assertInsideTarget(target, item.dest);
      mkdirSync(dirname(item.dest), { recursive: true });
      // Byte-exact copy.
      copyFileSync(item.src, item.dest);
    }
    for (const item of allDeletions) {
      assertInsideTarget(target, item.path);
      rmSync(item.path, { force: false });
    }
    // Clean up empty directories left behind under managed areas (data/cms/img/assets/config).
    for (const name of ["data", "cms", "img", "assets", "config"]) {
      cleanupEmptyDirsUnder(join(target, name), target);
    }
  }

  const copied = toCopy.length;
  const deleted = allDeletions.length;
  const kept = unchanged + keptUnreferencedImages.length;
  console.log("");
  console.log(formatSummary({ copied, unchanged, deleted, kept, dryRun }));

  // Final git commands for the user to run in the target repo.
  const commitMsg = `Update ${site} ${new Date().toISOString()}`;
  console.log("");
  console.log("Next commands (run in the target repo):");
  console.log("  git add -A");
  console.log(`  git commit -m ${JSON.stringify(commitMsg)}`);
  console.log("  git push");
}

main();
