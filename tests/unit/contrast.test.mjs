// tools/lib/contrast.mjs known-answer tests (WCAG 2.x relative luminance).
import { test } from "node:test";
import assert from "node:assert/strict";
import { contrastRatio, relativeLuminance } from "../../tools/lib/contrast.mjs";

test("contrast: black on white is 21:1, identical colours are 1:1", () => {
  assert.ok(Math.abs(contrastRatio("#000000", "#ffffff") - 21) < 1e-9);
  assert.ok(Math.abs(contrastRatio("#ffffff", "#000000") - 21) < 1e-9);
  assert.equal(contrastRatio("#1b6e3c", "#1b6e3c"), 1);
  assert.equal(relativeLuminance("#000000"), 0);
  assert.ok(Math.abs(relativeLuminance("#ffffff") - 1) < 1e-12);
});

test("contrast: published WCAG anchor values", () => {
  // Well-known reference ratios against white (rounded to 2 decimals).
  const anchors = [
    ["#ff0000", 4.0],
    ["#0000ff", 8.59],
    ["#008000", 5.14],
    ["#767676", 4.54],
    ["#777777", 4.48],
  ];
  for (const [hex, expected] of anchors) {
    const ratio = contrastRatio(hex, "#ffffff");
    assert.ok(Math.abs(ratio - expected) < 0.02, `${hex} on white: ${ratio} vs ~${expected}`);
  }
});

test("contrast: shorthand hex expands and case is ignored; invalid input throws", () => {
  assert.equal(contrastRatio("#000", "#FFF"), contrastRatio("#000000", "#ffffff"));
  assert.throws(() => contrastRatio("red", "#ffffff"), TypeError);
  assert.throws(() => contrastRatio("#12345", "#ffffff"), TypeError);
  assert.throws(() => relativeLuminance(42), TypeError);
});
