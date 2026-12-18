#!/usr/bin/env node
// Verifies vendored site copies match cms/dist byte-for-byte (Architecture.md 15.3).
// Usage: node tools/check-vendor.mjs [--root <repoRoot>] [siteName...]

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

function walkFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return out;
}

function listSites(root) {
  const sitesDir = join(root, "sites");
  if (!existsSync(sitesDir)) return [];
  return readdirSync(sitesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => join(sitesDir, e.name))
    .sort();
}

export function checkVendor(root = repoRoot, siteDirs = null) {
  const distDir = join(root, "cms", "dist");
  const distStat = statSync(distDir, { throwIfNoEntry: false });
  if (!distStat || !distStat.isDirectory()) {
    return { ok: false, errors: [`missing cms/dist: ${distDir}`] };
  }
  const sites = siteDirs && siteDirs.length > 0 ? siteDirs : listSites(root);
  if (sites.length === 0) return { ok: false, errors: ["no sites found to check"] };

  const distFiles = walkFiles(distDir).map((f) => relative(distDir, f).split(String.fromCharCode(92)).join('/'));
  const errors = [];

  for (const siteDir of sites) {
    const cmsDir = join(siteDir, "cms");
    const cmsStat = statSync(cmsDir, { throwIfNoEntry: false });
    if (!cmsStat || !cmsStat.isDirectory()) {
      errors.push(`missing vendored cms dir: ${cmsDir}`);
      continue;
    }
    const siteFiles = walkFiles(cmsDir).map((f) => relative(cmsDir, f).split(String.fromCharCode(92)).join('/'));
    const distSet = new Set(distFiles);
    const siteSet = new Set(siteFiles);

    for (const rel of distFiles) {
      if (!siteSet.has(rel)) {
        errors.push(`${siteDir}: missing file ${rel}`);
        continue;
      }
      const a = readFileSync(join(distDir, rel));
      const b = readFileSync(join(cmsDir, rel));
      if (!a.equals(b)) errors.push(`${siteDir}: differs ${rel}`);
    }
    for (const rel of siteFiles) {
      if (!distSet.has(rel)) errors.push(`${siteDir}: extra file ${rel}`);
    }
  }

  return { ok: errors.length === 0, errors, sitesChecked: sites.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const rootIdx = args.indexOf("--root");
  let root = repoRoot;
  if (rootIdx !== -1) {
    root = resolve(args[rootIdx + 1] || repoRoot);
    args.splice(rootIdx, 2);
  }
  const siteDirs = args.length > 0
    ? args.map((a) => {
        const direct = resolve(root, a);
        if (existsSync(join(direct, "config")) || existsSync(join(direct, "index.html"))) return direct;
        return join(root, "sites", a);
      })
    : null;
  const result = checkVendor(root, siteDirs);
  if (!result.ok) {
    for (const err of result.errors) console.error(`check-vendor FAIL: ${err}`);
    process.exit(1);
  }
  console.log(`check-vendor OK (${result.sitesChecked} site(s))`);
}
