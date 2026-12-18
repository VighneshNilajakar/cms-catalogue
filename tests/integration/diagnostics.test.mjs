import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateDiagnostics } from "../../cms/src/app.js";

test("7.8: record-level diagnostics collapse to one group per code with a count and at most 3 sample ids", () => {
  const issues = [];
  for (let i = 0; i < 2000; i++) issues.push({ code: "no-stock-entry", where: `p_${i}`, message: `product p_${i} has no stock entry` });
  const groups = aggregateDiagnostics(issues);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].key, "no-stock-entry");
  assert.equal(groups[0].count, 2000);
  assert.deepEqual(groups[0].samples, ["p_0", "p_1", "p_2"]);
});

test("7.8: different codes stay separate groups; guard issues group by guard and path without array indices", () => {
  const groups = aggregateDiagnostics([
    { code: "no-stock-entry", where: "p_1", message: "x" },
    { code: "invalid-stock-entry", where: "p_2", message: "y" },
    { level: "warn", guard: "G-05", path: "products[3].price", message: "z" },
    { level: "warn", guard: "G-05", path: "products[9].price", message: "z" },
  ]);
  assert.deepEqual(groups.map((g) => [g.key, g.count]), [
    ["no-stock-entry", 1],
    ["invalid-stock-entry", 1],
    ["G-05|products[].price", 2],
  ]);
});

test("7.8: a non-array input yields no groups and never throws", () => {
  assert.deepEqual(aggregateDiagnostics(undefined), []);
  assert.deepEqual(aggregateDiagnostics(null), []);
});
