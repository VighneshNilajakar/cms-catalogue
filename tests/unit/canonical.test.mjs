import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  canonicalStringify,
  canonicalBytes,
  manifestStringify,
  sha256Hex,
  hash8OfBytes,
  hash8OfValue,
  sortProductsById,
} from "../../tools/lib/canonical.mjs";

test("same input gives the same bytes and hash", () => {
  const value = { b: [1, 2, { d: 4, c: 3 }], a: "x" };
  assert.equal(canonicalStringify(value), canonicalStringify(value));
  assert.deepEqual(canonicalBytes(value), canonicalBytes(value));
  assert.equal(hash8OfValue(value), hash8OfValue(value));
});

test("key-order independence: object key insertion order does not matter", () => {
  const one = { b: 1, a: { d: 4, c: 3 }, c: [3, 2, 1] };
  const two = { c: [3, 2, 1], a: { c: 3, d: 4 }, b: 1 };
  assert.equal(canonicalStringify(one), canonicalStringify(two));
  assert.equal(hash8OfValue(one), hash8OfValue(two));
  // Arrays are NOT sorted: element order stays significant.
  const reorderedArray = { b: 1, a: { d: 4, c: 3 }, c: [1, 2, 3] };
  assert.notEqual(canonicalStringify(one), canonicalStringify(reorderedArray));
});

test("known-answer: SHA-256 computed independently with node:crypto", () => {
  const value = { b: [1, 2], a: 1 };
  const expectedCanonical = '{"a":1,"b":[1,2]}';
  const expectedSha256 = createHash("sha256").update(expectedCanonical, "utf8").digest("hex");
  assert.equal(canonicalStringify(value), expectedCanonical);
  assert.equal(sha256Hex(canonicalBytes(value)), expectedSha256);
  assert.equal(hash8OfValue(value), expectedSha256.slice(0, 8));
  assert.equal(hash8OfBytes(Buffer.from(expectedCanonical, "utf8")), expectedSha256.slice(0, 8));
});

test("8-hex file-name convention (6.1 patterns)", () => {
  const h = hash8OfValue({ schemaVersion: 1, products: [] });
  assert.match(h, /^[0-9a-f]{8}$/);
  assert.match(`catalog.${h}.json`, /^catalog\.[0-9a-f]{8}\.json$/);
  assert.match(`stock.${h}.json`, /^stock\.[0-9a-f]{8}\.json$/);
  assert.match(`taxonomy.${h}.json`, /^taxonomy\.[0-9a-f]{8}\.json$/);
});

test("stock items keys canonicalise in ascending order", () => {
  const stock = { schemaVersion: 1, items: { p_2: { price: 2, a: "in" }, p_1: { price: 1, a: "low" } } };
  const s = canonicalStringify(stock);
  assert.ok(s.indexOf('"p_1"') < s.indexOf('"p_2"'), s);
});

test("catalog products sort by id in byte order (sortProductsById)", () => {
  const products = [{ id: "p_2" }, { id: "P_1" }, { id: "p_10" }, { id: "p-1" }, { id: "p_1" }];
  const sorted = sortProductsById(products);
  assert.deepEqual(
    sorted.map((p) => p.id),
    ["P_1", "p-1", "p_1", "p_10", "p_2"]
  );
  // Input array is not mutated.
  assert.deepEqual(products.map((p) => p.id), ["p_2", "P_1", "p_10", "p-1", "p_1"]);
});

test("manifest form: 2-space indent, exactly one trailing newline", () => {
  const s = manifestStringify({ b: 1, a: 2 });
  assert.equal(s, '{\n  "a": 2,\n  "b": 1\n}\n');
  assert.ok(s.endsWith("}\n") && !s.endsWith("\n\n"));
});

test("UTF-8 encoding with no BOM", () => {
  const bytes = canonicalBytes({ symbol: "₹" });
  assert.notDeepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(bytes.toString("utf8"), canonicalStringify({ symbol: "₹" }));
  assert.ok(bytes.length > '{"symbol":"₹"}'.length - 2); // multi-byte char present
});
