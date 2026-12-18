import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCENARIO_NAMES, scenarioValidatorExpectation, writeScenario } from "../../tools/gen-data.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const scenariosRoot = join(repoRoot, "fixtures", "scenarios");

function runValidate(dir) {
  return spawnSync(process.execPath, [join(repoRoot, "tools", "validate.mjs"), dir], { cwd: repoRoot, encoding: "utf8" });
}

function readScenarioManifest(name, alt = false) {
  const file = alt ? "manifest.alt.json" : "manifest.json";
  return JSON.parse(readFileSync(join(scenariosRoot, name, "data", file), "utf8"));
}

test("scenarios: every 14.8 folder exists, is labelled, and validates exactly as classified", () => {
  assert.equal(SCENARIO_NAMES.length, 28);
  const readme = readFileSync(join(scenariosRoot, "README.md"), "utf8");
  for (const name of SCENARIO_NAMES) {
    const dir = join(scenariosRoot, name);
    assert.ok(existsSync(dir) && statSync(dir).isDirectory(), `missing scenario dir ${name}`);
    assert.ok(readme.includes(name), `README labels scenario ${name}`);
    const check = runValidate(dir);
    const expected = scenarioValidatorExpectation(name);
    if (expected === "valid") {
      assert.equal(check.status, 0, `${name} must validate: ${check.stdout}${check.stderr}`);
    } else {
      assert.equal(check.status, 1, `${name} is intentionally invalid and must fail validation`);
    }
  }
});

test("scenarios: freshness scenarios ship the fixed 9.7 instant (missing/invalid labelled)", () => {
  for (const name of ["fresh", "stale", "exactly-36h", "36h-plus-1min", "timestamp-future"]) {
    assert.equal(readScenarioManifest(name).lastSyncAt, "2026-12-10T22:41:07+05:30", name);
  }
  assert.equal("lastSyncAt" in readScenarioManifest("timestamp-missing"), false);
  assert.equal(readScenarioManifest("timestamp-invalid").lastSyncAt, "10/12/2026");
});

test("scenarios: version-change and manifest-only-update alt manifests are consistent", () => {
  const vc = readScenarioManifest("version-change");
  const vcAlt = readScenarioManifest("version-change", true);
  assert.equal(vc.datasetVersion, 1);
  assert.equal(vcAlt.datasetVersion, 2);
  assert.notEqual(vcAlt.files.catalog.path, vc.files.catalog.path);
  assert.ok(existsSync(join(scenariosRoot, "version-change", "data", vcAlt.files.catalog.path)));
  assert.ok(existsSync(join(scenariosRoot, "version-change", "data", vcAlt.files.stock.path)));

  const mo = readScenarioManifest("manifest-only-update");
  const moAlt = readScenarioManifest("manifest-only-update", true);
  assert.equal(moAlt.datasetVersion, mo.datasetVersion);
  assert.notEqual(moAlt.lastSyncAt, mo.lastSyncAt);
  assert.deepEqual(moAlt.files, mo.files);
});

test("scenarios: race, empty, invalid-records and images fixtures carry their intended defects", () => {
  // datafile-404-race: v2 manifest references a catalogue file that is absent.
  const race = readScenarioManifest("datafile-404-race");
  assert.equal(race.datasetVersion, 2);
  assert.equal(existsSync(join(scenariosRoot, "datafile-404-race", "data", race.files.catalog.path)), false);

  // empty-catalogue: truthful zero counts.
  const empty = readScenarioManifest("empty-catalogue");
  assert.equal(empty.files.catalog.count, 0);
  assert.equal(empty.files.stock.count, 0);

  // invalid-records (E-08, E-12, E-13, E-19, E-25, E-26 in one runtime fixture).
  const inv = readScenarioManifest("invalid-records");
  const catalog = JSON.parse(readFileSync(join(scenariosRoot, "invalid-records", "data", inv.files.catalog.path), "utf8"));
  const stock = JSON.parse(readFileSync(join(scenariosRoot, "invalid-records", "data", inv.files.stock.path), "utf8"));
  assert.ok(catalog.products.some((p) => p.image?.id === "ZZ"), "E-08 invalid image id");
  assert.ok(catalog.products.some((p) => p.category === "no-such-cat"), "E-26 unknown category");
  assert.equal(new Set(catalog.products.map((p) => p.id)).size < catalog.products.length, true, "E-19 duplicate id");
  assert.ok("p_9999" in stock.items, "E-12 orphan stock");
  assert.equal(stock.items.p_1005.a, "lots", "E-13 invalid status");
  assert.equal(stock.items.p_1006.price, 19.999, "E-25 three-decimal price");

  // images/invalid-base: https base (schema-valid, runtime-rejected origin).
  const badBase = readScenarioManifest("images/invalid-base");
  assert.match(badBase.images.base, /^https:\/\//);
  // images/missing-file: same-origin base, no image files present.
  const missing = readScenarioManifest("images/missing-file");
  assert.equal(missing.images.base, "/img/");
  const imgFiles = readdirSync(join(scenariosRoot, "images", "missing-file", "img")).filter((f) => f.endsWith(".webp"));
  assert.deepEqual(imgFiles, []);
});

test("scenarios: regeneration is byte-identical and CLI --scenario works", (t) => {
  const base = mkdtempSync(join(tmpdir(), "cms-scen-"));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const snap = (root) => {
    const out = new Map();
    const walk = (dir, rel) => {
      for (const n of readdirSync(dir).sort()) {
        const abs = join(dir, n);
        const r = rel ? `${rel}/${n}` : n;
        if (statSync(abs).isDirectory()) walk(abs, r);
        else out.set(r, readFileSync(abs));
      }
    };
    walk(root, "");
    return out;
  };
  const a = join(base, "a");
  const b = join(base, "b");
  writeScenario("fresh", a);
  writeScenario("fresh", b);
  const committed = snap(join(scenariosRoot, "fresh"));
  const rebuilt = snap(a);
  assert.deepEqual([...rebuilt.keys()].sort(), [...committed.keys()].sort(), "fresh file list matches committed fixture");
  for (const key of committed.keys()) assert.ok(rebuilt.get(key).equals(committed.get(key)), `bytes differ for ${key}`);
  assert.deepEqual([...snap(b).keys()].sort(), [...rebuilt.keys()].sort());

  const cliOut = join(base, "cli");
  const result = spawnSync(process.execPath, [join(repoRoot, "tools", "gen-data.mjs"), "--scenario", "empty-catalogue", "--out", cliOut], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(runValidate(cliOut).status, 0);
});
