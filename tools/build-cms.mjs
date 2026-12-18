#!/usr/bin/env node
// Builds cms/dist from cms/src (Architecture.md 15.3, AD-50).
// Runs source and CSS lints, copies cms/src/** unchanged into cms/dist/,
// writes cms/dist/VERSION (from cms/VERSION) and cms/dist/FILES.sha256.
// No minification, transpiling or concatenation.

import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { sha256Hex } from "./lib/canonical.mjs";

const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

function fail(message) {
  console.error(`build-cms FAIL: ${message}`);
  process.exit(1);
}

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", shell: false });
  if (r.error) fail(`${cmd} ${args.join(" ")}: ${r.error.message}`);
  if (r.status !== 0) fail(`${cmd} ${args.join(" ")} exited with ${r.status}`);
}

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

export function buildCms(root = repoRoot) {
  const srcDir = join(root, "cms", "src");
  const distDir = join(root, "cms", "dist");
  const versionFile = join(root, "cms", "VERSION");

  const srcStat = statSync(srcDir, { throwIfNoEntry: false });
  if (!srcStat || !srcStat.isDirectory()) fail(`missing cms/src: ${srcDir}`);
  const version = readFileSync(versionFile, "utf8").trim();
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version)) {
    fail(`cms/VERSION must contain a semver-like value, got: ${JSON.stringify(version)}`);
  }

  // Lints first (15.3). Run the real lint tools but lint the target root's sources.
  const toolsDir = resolve(fileURLToPath(new URL(".", import.meta.url)));
  run(process.execPath, [join(toolsDir, "lint-source.mjs"), join(root, "cms", "src")], root);
  run(process.execPath, [join(toolsDir, "lint-css.mjs"), join(root, "cms", "src", "styles")], root);

  // Fresh dist copy of src/** unchanged.
  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });
  cpSync(srcDir, distDir, { recursive: true });

  // VERSION written from cms/VERSION (source of truth, never modified).
  writeFileSync(join(distDir, "VERSION"), version + "\n");

  // FILES.sha256 covers every file in dist except FILES.sha256 itself.
  const files = walkFiles(distDir).filter((f) => relative(distDir, f).split(String.fromCharCode(92)).join('/') !== "FILES.sha256");
  const lines = files.map((f) => {
    const rel = relative(distDir, f).split(String.fromCharCode(92)).join('/');
    const hex = sha256Hex(readFileSync(f));
    return `${hex}  ${rel}`;
  });
  writeFileSync(join(distDir, "FILES.sha256"), lines.join("\n") + "\n");

  return { version, fileCount: files.length + 1 };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { version, fileCount } = buildCms(process.argv[2] ? resolve(process.argv[2]) : repoRoot);
    console.log(`build-cms OK version=${version} files=${fileCount}`);
  } catch (err) {
    fail(err && err.message ? err.message : String(err));
  }
}
