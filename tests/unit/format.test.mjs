import { test } from "node:test";
import assert from "node:assert/strict";
import * as format from "../../cms/src/core/format.js";
import { formatAttributeValue, formatPrice } from "../../cms/src/core/format.js";

const INR_IN = { locale: "en-IN", currency: "INR" };

function digitsOf(formatted) {
  return formatted.replace(/[^0-9.]/g, "");
}

function expectedDigits(cents) {
  const whole = Math.floor(cents / 100);
  const frac = cents % 100;
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, "0")}`;
}

// Small deterministic PRNG (mulberry32) for the seeded T-PRICE sample.
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("format.js exports exactly formatPrice and formatAttributeValue", () => {
  assert.deepEqual(Object.keys(format).sort(), ["formatAttributeValue", "formatPrice"]);
});

test("formatPrice: whole numbers have no fraction, others exactly two digits (6.14)", () => {
  assert.equal(formatPrice(5, null, INR_IN), "₹5");
  assert.equal(formatPrice(45, null, INR_IN), "₹45");
  assert.equal(formatPrice(62.5, null, INR_IN), "₹62.50");
  assert.equal(formatPrice(0.01, null, INR_IN), "₹0.01");
  assert.equal(formatPrice(12.5, null, INR_IN), "₹12.50");
  assert.equal(digitsOf(formatPrice(10000000, null, INR_IN)), "10000000");
});

test("formatPrice: per-unit suffix uses the pricePerUnit string template", () => {
  const strings = (key, params) =>
    key === "pricePerUnit" ? `${params.price} / ${params.unit}` : key;
  assert.equal(formatPrice(62.5, "kg", { ...INR_IN, strings }), "₹62.50 / kg");
  // No strings supplied: the documented default template applies.
  assert.equal(formatPrice(62.5, "kg", INR_IN), "₹62.50 / kg");
  // A plain table works too.
  assert.equal(
    formatPrice(62.5, "kg", { ...INR_IN, strings: { pricePerUnit: "{price} per {unit}" } }),
    "₹62.50 per kg",
  );
  assert.equal(formatPrice(62.5, null, INR_IN), "₹62.50");
  assert.equal(formatPrice(62.5, "", INR_IN), "₹62.50");
});

test("formatPrice: unrecognised currency falls back to code + plain number (6.14)", () => {
  assert.equal(formatPrice(62.5, null, { locale: "en-IN", currency: "INR!" }), "INR! 62.50");
  assert.equal(formatPrice(5, null, { locale: "en-IN", currency: "INR!" }), "INR! 5");
  assert.equal(formatPrice(62.5, "kg", { locale: "en-IN", currency: "INR!" }), "INR! 62.50 / kg");
  // An invalid locale takes the same plain fallback rather than throwing.
  assert.equal(formatPrice(62.5, null, { locale: "not_a_locale!!", currency: "INR" }), "INR 62.50");
});

test("formatPrice: invalid prices format to empty string, never rounded", () => {
  for (const bad of [0, 0.001, 19.999, 10000000.01, -5, Number.NaN, Number.POSITIVE_INFINITY, "45", null, undefined]) {
    assert.equal(formatPrice(bad, null, INR_IN), "", String(bad));
  }
  assert.equal(formatPrice(19.999, "kg", INR_IN), "");
});

test("T-PRICE (6.14): exhaustive cents 1..1,000,000 keep exact digits", () => {
  for (let cents = 1; cents <= 1000000; cents += 1) {
    const price = cents / 100;
    const formatted = formatPrice(price, null, INR_IN);
    assert.equal(digitsOf(formatted), expectedDigits(cents), `cents=${cents} price=${price} got=${formatted}`);
  }
});

test("T-PRICE (6.14): seeded sample of 2,000 values up to 10,000,000.00", () => {
  const random = seededRandom(0xc0ffee);
  for (let i = 0; i < 2000; i += 1) {
    const cents = 1 + Math.floor(random() * 1000000000);
    const price = cents / 100;
    const formatted = formatPrice(price, null, INR_IN);
    assert.equal(digitsOf(formatted), expectedDigits(cents), `cents=${cents} price=${price} got=${formatted}`);
  }
});

test("formatAttributeValue: text, number (with unit), bool, and mismatches", () => {
  const textDef = { key: "material", label: "Material", type: "text" };
  const numDef = { key: "weight", label: "Weight", type: "number", unit: "g" };
  const boolDef = { key: "organic", label: "Organic", type: "bool" };

  assert.equal(formatAttributeValue(textDef, "Cotton", null), "Cotton");
  assert.equal(formatAttributeValue(textDef, 42, null), "42");
  assert.equal(formatAttributeValue(numDef, 250, null), "250 g");
  assert.equal(formatAttributeValue(numDef, 4.5, null), "4.5 g");
  assert.equal(formatAttributeValue({ type: "number" }, 10000000, null), "10000000");
  assert.equal(formatAttributeValue(boolDef, true, null), "Yes");
  assert.equal(formatAttributeValue(boolDef, false, null), "No");
  assert.equal(formatAttributeValue(boolDef, true, { boolTrue: "Ja", boolFalse: "Nein" }), "Ja");
  assert.equal(formatAttributeValue(boolDef, false, (key) => (key === "boolFalse" ? "Nee" : key)), "Nee");
  // A t() that returns the key itself (missing string) falls back to Yes/No.
  assert.equal(formatAttributeValue(boolDef, true, (key) => key), "Yes");

  assert.equal(formatAttributeValue(numDef, "250", null), "");
  assert.equal(formatAttributeValue(boolDef, "true", null), "");
  assert.equal(formatAttributeValue(textDef, null, null), "");
  assert.equal(formatAttributeValue(textDef, undefined, null), "");
  assert.equal(formatAttributeValue(textDef, Number.NaN, null), "");
  assert.equal(formatAttributeValue(textDef, { nested: true }, null), "");
  assert.equal(formatAttributeValue(null, "loose", null), "loose");
});
