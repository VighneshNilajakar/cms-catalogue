#!/usr/bin/env node
// Workflow tool (not part of the product, never shipped). One deterministic gate for
// committing phase work, so a commit can only happen when the checks are green.
//
//   node tools/commit-step.mjs status [phase|step-id]
//   node tools/commit-step.mjs commit  <id> "<title>" ["<body>"] [--no-push]
//   node tools/commit-step.mjs blocked <id> "<reason>" ["<body>"] [--no-push]
//   node tools/commit-step.mjs ready   <phase> [--no-push]
//
// <id> is a step id such as 3.2, or a word such as setup. Exit codes:
// 0 ok, 2 gate failed (nothing committed), 3 guard refused (nothing committed), 4 usage error.
// Only Node built-ins are used. Fixed command strings only; user text goes to git as arguments.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const ALLOWED_DEPS = { minisearch: "7.2.0" };
const ALLOWED_DEV = { acorn: "8.19.0", ajv: "8.20.0", playwright: "1.66.0", sharp: "0.35.6" };
// Paths that automation may never commit. Architecture.md and Instructions.md change only by the user.
const FORBIDDEN = [
  /^node_modules\//,
  /^build\//,
  /^Architecture\.md$/,
  /^Instructions\.md$/,
  /(^|\/)\.env(\.|$)/,
];
const GATE = ["npm test", "npm run lint:source", "npm run lint:css"];
// From Phase 5 on, the vendored copies and cms/dist must match cms/src (check-vendor).
if (existsSync("tools/check-vendor.mjs")) GATE.push("node tools/check-vendor.mjs");

function git(args, opts = {}) {
  const r = spawnSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
  return { code: r.status === null ? 1 : r.status, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}

function fail(code, msg) {
  console.error(msg);
  process.exit(code);
}

function changedPaths() {
  const r = spawnSync("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) fail(4, `git status failed: ${(r.stderr || "").trim()}`);
  const parts = (r.stdout || "").split("\0").filter(Boolean);
  const paths = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    paths.push(entry.slice(3));
    if (entry[0] === "R" || entry[0] === "C" || entry[1] === "R" || entry[1] === "C") i++; // skip the original path of a rename or copy
  }
  return paths;
}

function guards() {
  const bad = changedPaths().filter((p) => FORBIDDEN.some((re) => re.test(p)));
  if (bad.length > 0) fail(3, `GUARD REFUSED: forbidden paths changed (never committed by automation): ${bad.join(", ")}`);
  if (existsSync("package.json")) {
    let pkg;
    try {
      pkg = JSON.parse(readFileSync("package.json", "utf8"));
    } catch (e) {
      fail(3, `GUARD REFUSED: package.json is not valid JSON: ${e.message}`);
    }
    const same = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b).sort());
    if (!same(pkg.dependencies, ALLOWED_DEPS) || !same(pkg.devDependencies, ALLOWED_DEV))
      fail(3, "GUARD REFUSED: package.json dependencies differ from the approved set (minisearch 7.2.0; acorn 8.19.0, ajv 8.20.0, playwright 1.66.0, sharp 0.35.6, exact). Adding a package needs the user's approval.");
  }
}

function runGate() {
  const results = [];
  let tests = "n/a";
  for (const cmd of GATE) {
    const r = spawnSync(cmd, { shell: true, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    const out = `${r.stdout || ""}${r.stderr || ""}`;
    if (cmd === "npm test") {
      const m = out.match(/(?:#|ℹ)\s*pass\s+(\d+)/);
      if (m) tests = m[1];
    }
    if (r.status !== 0) {
      console.error(out.split("\n").slice(-60).join("\n"));
      fail(2, `GATE FAILED: "${cmd}" exited with ${r.status}. Nothing committed.`);
    }
    results.push(cmd);
  }
  return { tests };
}

function currentBranch() {
  const r = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  if (r.code !== 0) fail(4, "not inside a git repository");
  if (r.out === "HEAD") fail(4, "detached HEAD: check out a branch first");
  return r.out;
}

function push(noPush, extraRefs = []) {
  if (noPush) return "skipped";
  const r = git(["push", "origin", "HEAD", ...extraRefs], { env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, timeout: 90000 });
  if (r.code === 0) return "ok";
  console.error(`PUSH FAILED (commit kept locally): ${r.err.split("\n").slice(-3).join(" | ")}`);
  return "FAILED";
}

function subjectFor(kind, id, text) {
  const title = text.replace(/\s+/g, " ").trim().slice(0, 100);
  if (!title) fail(4, "a non-empty title is required");
  if (kind === "blocked") return `blocked(${id}): ${title}`;
  return /^\d+\.\d+$/.test(id) ? `step(${id}): ${title}` : `chore(${id}): ${title}`;
}

function commitAll(subject, body) {
  const add = git(["add", "-A"]);
  if (add.code !== 0) fail(4, `git add failed: ${add.err}`);
  if (git(["diff", "--cached", "--quiet"]).code === 0) return null; // nothing staged
  const args = ["commit", "-m", subject];
  if (body) args.push("-m", body);
  const c = git(args);
  if (c.code !== 0) fail(4, `git commit failed: ${c.err || c.out}`);
  return git(["rev-parse", "--short", "HEAD"]).out;
}

function parseArgs(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const pos = argv.filter((a) => !a.startsWith("--"));
  return { flags, pos };
}

function stepStates() {
  // newest first: the first subject seen for an id decides its state
  const log = git(["log", "--format=%s", "-n", "500"]).out.split("\n");
  const states = new Map();
  for (const line of log) {
    const m = line.match(/^(step|blocked)\((\d+\.\d+)\): /);
    if (m && !states.has(m[2])) states.set(m[2], m[1] === "step" ? "done" : "BLOCKED");
  }
  return states;
}

function cmdStatus(arg) {
  const phase = arg ? String(arg).split(".")[0] : null; // accepts a phase (3) or a step id (3.2)
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]).out;
  const dirty = changedPaths();
  const states = stepStates();
  const tags = git(["tag", "--list", "phase-*-ready"]).out.split("\n").filter(Boolean);
  console.log(`branch: ${branch}`);
  console.log(`uncommitted files: ${dirty.length}${dirty.length ? ` (${dirty.slice(0, 8).join(", ")}${dirty.length > 8 ? ", ..." : ""})` : ""}`);
  console.log(`verified phases (tags): ${tags.length ? tags.join(", ") : "none"}`);
  if (phase) {
    const prev = Number(phase) - 1;
    console.log(`previous phase verified (phase-${prev}-ready): ${tags.includes(`phase-${prev}-ready`) ? "yes" : "NO"}`);
    const mine = [...states].filter(([id]) => id.startsWith(`${phase}.`));
    console.log(`phase ${phase} steps with a commit: ${mine.length ? mine.map(([id, s]) => `${id}=${s}`).join(", ") : "none"}`);
  }
  console.log("last commits:");
  console.log(git(["log", "--oneline", "-n", "5"]).out.split("\n").map((l) => `  ${l}`).join("\n"));
}

function cmdCommit(kind, pos, flags) {
  const [id, title, body] = pos;
  if (!id || !/^[A-Za-z0-9._-]+$/.test(id) || !title) fail(4, `usage: commit-step.mjs ${kind} <id> "<title>" ["<body>"] [--no-push]`);
  currentBranch();
  guards();
  let tests = "n/a";
  if (kind === "commit") {
    ({ tests } = runGate());
    if (/^\d+\.\d+$/.test(id)) {
      if (!changedPaths().includes("docs/PROGRESS.md"))
        fail(3, "GUARD REFUSED: docs/PROGRESS.md was not updated for this step. Update it, then commit again.");
    }
  }
  const subject = subjectFor(kind, id, title);
  const fullBody = [body, kind === "commit" ? `Gate: npm test (${tests} pass), lint:source OK, lint:css OK, check-vendor OK` : "Gate: NOT RUN (blocked checkpoint)"].filter(Boolean).join("\n\n");
  const hash = commitAll(subject, fullBody);
  if (hash === null) {
    console.log(`NOTHING TO COMMIT for ${id} (working tree already matches HEAD)`);
    return;
  }
  const pushed = push(flags.has("--no-push"));
  console.log(kind === "commit" ? `COMMITTED ${subject} | ${hash} | tests: ${tests} pass | push: ${pushed}` : `BLOCKED-CHECKPOINT ${subject} | ${hash} | push: ${pushed}`);
}

function cmdReady(pos, flags) {
  const [phase] = pos;
  if (!phase || !/^\d+$/.test(phase)) fail(4, "usage: commit-step.mjs ready <phase> [--no-push]");
  const report = `docs/VERIFY-${phase}.md`;
  if (!existsSync(report)) fail(3, `GUARD REFUSED: ${report} does not exist`);
  const lines = readFileSync(report, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines[lines.length - 1] !== `PHASE ${phase}: READY`) fail(3, `GUARD REFUSED: last line of ${report} is not "PHASE ${phase}: READY"`);
  currentBranch();
  guards();
  const { tests } = runGate();
  const hash = commitAll(`phase(${phase}): verified READY`, `Gate: npm test (${tests} pass), lint:source OK, lint:css OK, check-vendor OK\nReport: ${report}`);
  const tag = `phase-${phase}-ready`;
  const t = git(["tag", "-f", tag]);
  if (t.code !== 0) fail(4, `git tag failed: ${t.err}`);
  const pushed = push(flags.has("--no-push"), [`+refs/tags/${tag}`]);
  console.log(`READY phase ${phase} | commit: ${hash === null ? "none needed" : hash} | tag: ${tag} | tests: ${tests} pass | push: ${pushed}`);
}

const [cmd, ...rest] = process.argv.slice(2);
const { flags, pos } = parseArgs(rest);
if (cmd === "status") cmdStatus(pos[0]);
else if (cmd === "commit" || cmd === "blocked") cmdCommit(cmd, pos, flags);
else if (cmd === "ready") cmdReady(pos, flags);
else fail(4, "usage: commit-step.mjs status [phase] | commit <id> \"<title>\" [\"<body>\"] | blocked <id> \"<reason>\" | ready <phase>");
