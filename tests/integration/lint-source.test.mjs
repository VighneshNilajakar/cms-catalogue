import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lintSourceText } from "../../tools/lint-source.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const fixturesDir = join(repoRoot, "tests/integration/lint-source-fixtures");
const lintPath = join(repoRoot, "tools/lint-source.mjs");

function runCli(target) {
  return spawnSync(process.execPath, [lintPath, target], { cwd: repoRoot, encoding: "utf8" });
}

test("one failing fixture per banned construct (4.3)", () => {
  const badFiles = readdirSync(fixturesDir)
    .filter((n) => n.startsWith("bad-") && n.endsWith(".js"))
    .sort();
  assert.ok(badFiles.length >= 20, `expected >=20 banned fixtures, found ${badFiles.length}`);
  for (const file of badFiles) {
    const result = runCli(join(fixturesDir, file));
    assert.equal(result.status, 1, `${file} must fail the lint:\n${result.stdout}${result.stderr}`);
    assert.match(result.stdout, /FAIL/, `${file} output must report failure`);
  }
});

test("clean fixture using allowed B1 APIs passes", () => {
  const result = runCli(join(fixturesDir, "clean.js"));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /lint:source OK/);
});

test("vendor/ is parse-only for the banned-API scan but must not import", () => {
  const okResult = runCli(join(fixturesDir, "vendor/ok-parse-only.js"));
  assert.equal(okResult.status, 0, `vendor innerHTML must be exempt:\n${okResult.stdout}`);
  const badResult = runCli(join(fixturesDir, "vendor/bad-import.js"));
  assert.equal(badResult.status, 1, "vendor import must fail");
  assert.match(badResult.stdout, /must not contain import/);
});

test("lintSourceText: setTimeout with a function argument is allowed", () => {
  assert.deepEqual(lintSourceText("setTimeout(() => {}, 100);"), []);
  assert.ok(lintSourceText('setTimeout("x()", 100);').length > 0);
});

test("lintSourceText: await inside an async function is allowed", () => {
  assert.deepEqual(lintSourceText("async function f() { await Promise.resolve(1); }"), []);
});
