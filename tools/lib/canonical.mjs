// Canonical JSON serialisation and hashing (Architecture.md 6.1, AD-40).
// Compact form: UTF-8, no BOM, JSON.stringify with no whitespace, object keys
// sorted ascending in code-unit order recursively (key-order independent);
// arrays keep their order. Collection rules from 6.1 are data-level:
// catalog.products sorted by id ascending (sortProductsById) and stock.items
// keys ascending (implied by the recursive key sort). The manifest is the
// one pretty-printed exception: 2-space indent plus a trailing newline.

import { createHash } from "node:crypto";

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortKeysDeep(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value !== null && typeof value === "object") {
    const sorted = {};
    for (const key of Object.keys(value).sort(compareStrings)) {
      sorted[key] = sortKeysDeep(value[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalStringify(value) {
  return JSON.stringify(sortKeysDeep(value));
}

export function canonicalBytes(value) {
  return Buffer.from(canonicalStringify(value), "utf8");
}

export function manifestStringify(value) {
  return JSON.stringify(sortKeysDeep(value), null, 2) + "\n";
}

export function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function hash8OfBytes(data) {
  return sha256Hex(data).slice(0, 8);
}

export function hash8OfValue(value) {
  return hash8OfBytes(canonicalBytes(value));
}

export function sortProductsById(products) {
  return [...products].sort((a, b) => compareStrings(a.id, b.id));
}
