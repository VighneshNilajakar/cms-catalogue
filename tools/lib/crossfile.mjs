// Cross-file integrity rules CR-01..CR-13 (Architecture.md 6.12), owned by the
// L1 pre-publication validator (tools/validate.mjs). Pure checks over parsed
// documents: `fileBytes` is a Map of manifest-relative file name -> Buffer and
// `imageExists(name)` reports whether an image file name exists. Missing
// documents (null) skip the rules that need them; CR-01 still reports files
// that are absent from `fileBytes`.

import { hash8OfBytes } from "./canonical.mjs";

const HASHED_NAME = /^([a-z]+)\.([0-9a-f]{8})\.json$/;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;

function daysInMonth(year, month) {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

// Epoch ms for a real calendar timestamp, or null when the string is not a
// valid calendar date/time (the schema regex alone accepts e.g. Feb 30).
export function parseCalendarTimestamp(value) {
  if (typeof value !== "string") return null;
  const m = ISO_RE.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const ms = m[7] ? Number(m[7].padEnd(3, "0")) : 0;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  let offsetMinutes = 0;
  if (m[8] !== "Z") {
    const sign = m[8][0] === "-" ? -1 : 1;
    const oh = Number(m[8].slice(1, 3));
    const om = Number(m[8].slice(4, 6));
    if (oh > 23 || om > 59) return null;
    offsetMinutes = sign * (oh * 60 + om);
  }
  return Date.UTC(year, month - 1, day, hour, minute, second, ms) - offsetMinutes * 60000;
}

export function checkCrossFileRules({ manifest, taxonomy, catalog, stock, fileBytes, imageExists, fileNames = {} }) {
  const issues = [];
  const err = (rule, file, message) => issues.push({ rule, severity: "error", file, message });
  const warn = (rule, file, message) => issues.push({ rule, severity: "warning", file, message });
  const nameOf = (kind) => fileNames[kind] ?? kind;

  if (!manifest) return issues;

  // CR-01: referenced files exist and name hash equals content hash.
  const referenced = [
    ["taxonomy", manifest.files?.taxonomy?.path],
    ["catalog", manifest.files?.catalog?.path],
    ["stock", manifest.files?.stock?.path],
  ];
  for (const [kind, path] of referenced) {
    if (typeof path !== "string") continue;
    const match = HASHED_NAME.exec(path);
    if (!match) {
      err("CR-01", nameOf(kind), `manifest ${kind} path "${path}" is not a hashed file name`);
      continue;
    }
    const bytes = fileBytes.get(path);
    if (!bytes) {
      err("CR-01", nameOf(kind), `file ${path} referenced by manifest does not exist`);
    } else if (hash8OfBytes(bytes) !== match[2]) {
      err("CR-01", nameOf(kind), `file ${path} hash ${match[2]} does not match SHA-256 prefix ${hash8OfBytes(bytes)}`);
    }
  }

  // CR-02: manifest counts equal actual numbers.
  if (catalog && Array.isArray(catalog.products) && typeof manifest.files?.catalog?.count === "number") {
    if (manifest.files.catalog.count !== catalog.products.length) {
      err("CR-02", nameOf("catalog"), `catalog count ${manifest.files.catalog.count} != actual products ${catalog.products.length}`);
    }
  }
  if (stock && stock.items && typeof manifest.files?.stock?.count === "number") {
    const actual = Object.keys(stock.items).length;
    if (manifest.files.stock.count !== actual) {
      err("CR-02", nameOf("stock"), `stock count ${manifest.files.stock.count} != actual entries ${actual}`);
    }
  }

  // CR-03: every document carries the manifest schemaVersion.
  for (const [kind, doc] of [["taxonomy", taxonomy], ["catalog", catalog], ["stock", stock]]) {
    if (doc && doc.schemaVersion !== manifest.schemaVersion) {
      err("CR-03", nameOf(kind), `${kind} schemaVersion ${doc.schemaVersion} != manifest ${manifest.schemaVersion}`);
    }
  }

  // CR-04: product ids unique.
  const productIds = new Set();
  if (catalog && Array.isArray(catalog.products)) {
    for (const p of catalog.products) {
      if (productIds.has(p.id)) err("CR-04", nameOf("catalog"), `duplicate product id ${p.id}`);
      productIds.add(p.id);
    }
    // CR-05: at most 10,000 products.
    if (catalog.products.length > 10000) {
      err("CR-05", nameOf("catalog"), `catalog holds ${catalog.products.length} products (max 10000)`);
    }
  }

  // CR-06 / CR-07 / CR-08 / CR-12 need taxonomy-derived sets.
  const categoryIds = new Set();
  const topLevelIds = new Set();
  const attrDefs = new Map();
  if (taxonomy && Array.isArray(taxonomy.categories)) {
    const seen = new Set();
    for (const c of taxonomy.categories) {
      if (seen.has(c.id)) err("CR-07", nameOf("taxonomy"), `duplicate taxonomy id ${c.id}`);
      seen.add(c.id);
      categoryIds.add(c.id);
      if (c.parent === null) topLevelIds.add(c.id);
    }
    for (const c of taxonomy.categories) {
      if (c.parent !== null && c.parent !== undefined) {
        if (!seen.has(c.parent)) err("CR-07", nameOf("taxonomy"), `category ${c.id} parent ${c.parent} does not exist`);
        else if (!topLevelIds.has(c.parent)) err("CR-07", nameOf("taxonomy"), `category ${c.id} parent ${c.parent} is not a top-level category`);
      }
    }
  }
  if (taxonomy && Array.isArray(taxonomy.attributeDefs)) {
    for (const def of taxonomy.attributeDefs) attrDefs.set(def.key, def);
  }

  if (catalog && Array.isArray(catalog.products)) {
    for (const p of catalog.products) {
      if (typeof p.category === "string" && taxonomy && !categoryIds.has(p.category)) {
        err("CR-06", nameOf("catalog"), `product ${p.id} category ${p.category} is not in the taxonomy`);
      }
      if (p.attrs && typeof p.attrs === "object") {
        for (const [key, val] of Object.entries(p.attrs)) {
          const def = attrDefs.get(key);
          if (taxonomy && !def) {
            warn("CR-08", nameOf("catalog"), `product ${p.id} attribute ${key} is not declared in attributeDefs`);
          } else if (def) {
            const typeOk =
              def.type === "bool" ? typeof val === "boolean" :
              def.type === "number" ? typeof val === "number" :
              def.type === "text" ? typeof val === "string" : true;
            if (!typeOk) warn("CR-12", nameOf("catalog"), `product ${p.id} attribute ${key} value does not match declared type ${def.type}`);
          }
        }
      }
    }
  }

  // CR-09: no orphan stock records.
  if (stock && stock.items && catalog) {
    for (const id of Object.keys(stock.items)) {
      if (!productIds.has(id)) err("CR-09", nameOf("stock"), `stock id ${id} has no product in the catalogue`);
    }
  }

  // CR-10: same-origin image base -> every referenced image must exist at every width.
  const images = manifest.images;
  if (images && typeof images.base === "string" && images.base.startsWith("/") && catalog && Array.isArray(catalog.products) && Array.isArray(images.widths)) {
    for (const p of catalog.products) {
      const imageId = p.image?.id;
      if (typeof imageId !== "string") continue;
      for (const w of images.widths) {
        const fileName = `${imageId}_${w}.webp`;
        if (!imageExists(fileName)) {
          err("CR-10", nameOf("catalog"), `product ${p.id} image file ${fileName} does not exist`);
        }
      }
    }
  }

  // CR-11: stock price rule.
  if (stock && stock.items) {
    for (const [id, entry] of Object.entries(stock.items)) {
      const price = entry?.price;
      if (typeof price !== "number" || !Number.isFinite(price) || price < 0.01 || price > 10000000 || Number(price.toFixed(2)) !== price) {
        err("CR-11", nameOf("stock"), `stock ${id} price ${price} violates the price rule (finite, 0.01..10000000, at most two decimals)`);
      }
    }
  }

  // CR-13: calendar-valid timestamps; publishedAt not earlier than lastSyncAt.
  const last = parseCalendarTimestamp(manifest.lastSyncAt);
  const published = parseCalendarTimestamp(manifest.publishedAt);
  if (manifest.lastSyncAt !== undefined && last === null) {
    err("CR-13", nameOf("manifest"), `lastSyncAt "${manifest.lastSyncAt}" is not a valid calendar timestamp`);
  }
  if (manifest.publishedAt !== undefined && published === null) {
    err("CR-13", nameOf("manifest"), `publishedAt "${manifest.publishedAt}" is not a valid calendar timestamp`);
  }
  if (last !== null && published !== null && published < last) {
    err("CR-13", nameOf("manifest"), `publishedAt is earlier than lastSyncAt`);
  }

  return issues;
}
