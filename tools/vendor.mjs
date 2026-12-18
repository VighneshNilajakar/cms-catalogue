#!/usr/bin/env node
// Vendors cms/dist into a site (Architecture.md 15.3).
// Usage: node tools/vendor.mjs <siteName|siteDir> [--root <repoRoot>]

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

function fail(message) {
  console.error(`vendor FAIL: ${message}`);
  process.exit(1);
}

function resolveSite(root, arg) {
  const direct = resolve(root, arg);
  if (existsSync(join(direct, "config")) || existsSync(join(direct, "index.html"))) return direct;
  const underSites = join(root, "sites", arg);
  if (existsSync(join(underSites, "config")) || existsSync(underSites)) return underSites;
  return underSites;
}

function listSites(root) {
  const sitesDir = join(root, "sites");
  if (!existsSync(sitesDir)) return [];
  return readdirSync(sitesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => join(sitesDir, e.name))
    .sort();
}

export function vendorSite(root, siteDir) {
  const distDir = join(root, "cms", "dist");
  const distStat = statSync(distDir, { throwIfNoEntry: false });
  if (!distStat || !distStat.isDirectory()) fail(`missing cms/dist (run build first): ${distDir}`);
  const versionFile = join(distDir, "VERSION");
  if (!existsSync(versionFile)) fail(`missing cms/dist/VERSION (run build first): ${versionFile}`);

  const target = join(siteDir, "cms");
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  cpSync(distDir, target, { recursive: true });
  return target;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const rootIdx = args.indexOf("--root");
  let root = repoRoot;
  if (rootIdx !== -1) {
    root = resolve(args[rootIdx + 1] || repoRoot);
    args.splice(rootIdx, 2);
  }
  const name = args[0];
  try {
    const sites = name ? [resolveSite(root, name)] : listSites(root);
    if (sites.length === 0) fail("no site specified and no sites found under sites/");
    for (const siteDir of sites) {
      const target = vendorSite(root, siteDir);
      console.log(`vendor OK ${siteDir} -> ${target}`);
    }
  } catch (err) {
    fail(err && err.message ? err.message : String(err));
  }
}
