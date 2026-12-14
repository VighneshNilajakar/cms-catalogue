import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lintCssText } from "../../tools/lint-css.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const fixturesDir = join(repoRoot, "tests/integration/lint-css-fixtures");
const lintPath = join(repoRoot, "tools/lint-css.mjs");

function runCli(target) {
  return spawnSync(process.execPath, [lintPath, target], { cwd: repoRoot, encoding: "utf8" });
}

test("one failing fixture per banned selector/at-rule/B1 feature (11.3, 4.3)", () => {
  const badFiles = readdirSync(fixturesDir)
    .filter((n) => n.startsWith("bad-") && n.endsWith(".css"))
    .sort();
  assert.ok(badFiles.length >= 15, `expected >=15 banned fixtures, found ${badFiles.length}`);
  for (const file of badFiles) {
    const result = runCli(join(fixturesDir, file));
    assert.equal(result.status, 1, `${file} must fail the lint:\n${result.stdout}${result.stderr}`);
    assert.match(result.stdout, /FAIL/, `${file} output must report failure`);
  }
});

test("required self-test selectors: body and * fail, .cms-root .x passes", () => {
  assert.ok(lintCssText("body { margin: 0; }").length > 0);
  assert.ok(lintCssText("* { box-sizing: border-box; }").length > 0);
  assert.deepEqual(lintCssText(".cms-root .x { color: red; }"), []);
  assert.deepEqual(lintCssText("html.cms-modal-open { overflow: hidden; }"), []);
});

test("clean fixture passes (prefixes, exception, grid gap, cms- keyframes, comments)", () => {
  const result = runCli(join(fixturesDir, "clean.css"));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /lint:css OK/);
});

test("lintCssText: comments are stripped without shifting line numbers", () => {
  const issues = lintCssText("/* body { x: y; } */\nsection { color: red; }");
  assert.equal(issues.length, 1);
  assert.equal(issues[0].line, 2);
});
