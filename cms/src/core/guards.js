// Minimum structural guards G-01..G-11 (Architecture.md 5.4, 6.11).
// Not a schema engine: file-level failures return null, bad records are
// excluded and counted, bad optional fields are dropped. Never throws,
// never repairs, never reads unknown keys (qty and friends included).

import {
  LIMITS,
  RE,
  SCHEMA_VERSIONS_SUPPORTED,
  STATUSES,
} from "./contract.js";

const CURRENCY_RE = /^[A-Z]{3}$/;
const ATTR_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function supportedVersion(value) {
  return Number.isInteger(value) && SCHEMA_VERSIONS_SUPPORTED.includes(value);
}

// A shortText/longText value: a non-empty string, or a language map with at
// least one entry whose values are all non-empty strings.
function isTextValue(value) {
  if (typeof value === "string") return value.length >= 1;
  if (!isObject(value)) return false;
  const entries = Object.values(value);
  return entries.length >= 1 && entries.every((entry) => typeof entry === "string" && entry.length >= 1);
}

function issue(level, guard, path, message) {
  return { level, guard, path, message };
}

export function isValidPrice(n) {
  try {
    return (
      typeof n === "number" &&
      Number.isFinite(n) &&
      n >= LIMITS.MIN_PRICE &&
      n <= LIMITS.MAX_PRICE &&
      Number(n.toFixed(2)) === n
    );
  } catch {
    return false;
  }
}

function guardManifestUnsafe(raw) {
  const issues = [];
  if (!isObject(raw)) {
    issues.push(issue("error", "G-02", "", "manifest is not an object"));
    return { value: null, issues };
  }
  if (!supportedVersion(raw.schemaVersion)) {
    issues.push(issue("error", "G-02", "schemaVersion", "manifest schemaVersion is not supported"));
  }
  if (!Number.isInteger(raw.datasetVersion) || raw.datasetVersion < 1) {
    issues.push(issue("error", "G-02", "datasetVersion", "datasetVersion must be an integer >= 1"));
  }
  if (typeof raw.currency !== "string" || !CURRENCY_RE.test(raw.currency)) {
    issues.push(issue("error", "G-02", "currency", "currency must match ^[A-Z]{3}$"));
  }
  const filePatterns = [
    ["taxonomy", RE.taxonomyFile],
    ["catalog", RE.catalogFile],
    ["stock", RE.stockFile],
  ];
  if (!isObject(raw.files)) {
    issues.push(issue("error", "G-02", "files", "files is missing or not an object"));
  } else {
    for (const [name, pattern] of filePatterns) {
      const file = raw.files[name];
      if (!isObject(file) || typeof file.path !== "string" || !pattern.test(file.path)) {
        issues.push(issue("error", "G-02", `files.${name}.path`, `files.${name}.path does not match its pattern`));
      }
    }
  }
  if (issues.length > 0) {
    return { value: null, issues };
  }

  // G-04: an invalid images block disables images; it is never fatal.
  let images = null;
  const rawImages = raw.images;
  const widthsValid =
    isObject(rawImages) &&
    Array.isArray(rawImages.widths) &&
    rawImages.widths.length >= 1 &&
    rawImages.widths.length <= 6 &&
    rawImages.widths.every((w) => Number.isInteger(w) && w >= 16 && w <= 4096) &&
    new Set(rawImages.widths).size === rawImages.widths.length;
  if (
    widthsValid &&
    rawImages.ext === "webp" &&
    typeof rawImages.base === "string" &&
    (RE.originPath.test(rawImages.base) || RE.httpsBase.test(rawImages.base))
  ) {
    images = { base: rawImages.base, ext: "webp", widths: [...rawImages.widths] };
  } else {
    issues.push(issue("warn", "G-04", "images", "images block is invalid; images disabled for this dataset"));
  }

  const files = {};
  for (const [name] of filePatterns) {
    files[name] = { path: raw.files[name].path, count: raw.files[name].count };
  }
  const value = {
    schemaVersion: raw.schemaVersion,
    datasetVersion: raw.datasetVersion,
    business: isObject(raw.business) ? { ...raw.business } : raw.business,
    lastSyncAt: raw.lastSyncAt,
    publishedAt: raw.publishedAt,
    currency: raw.currency,
    images,
    files,
  };
  return { value, issues };
}

function guardTaxonomyUnsafe(raw) {
  const issues = [];
  if (
    !isObject(raw) ||
    !Array.isArray(raw.categories) ||
    !Array.isArray(raw.attributeDefs) ||
    !supportedVersion(raw.schemaVersion)
  ) {
    issues.push(issue("error", "G-05", "", "taxonomy is not an object with categories and attributeDefs arrays at a supported schemaVersion"));
    return { value: null, issues };
  }

  const categories = [];
  raw.categories.forEach((entry, index) => {
    const path = `categories[${index}]`;
    if (
      !isObject(entry) ||
      typeof entry.id !== "string" ||
      !RE.categoryId.test(entry.id) ||
      !isTextValue(entry.name)
    ) {
      issues.push(issue("warn", "G-06", path, "category excluded: invalid id or unresolvable name"));
      return;
    }
    const category = { id: entry.id, name: entry.name, parent: entry.parent };
    if (entry.order !== undefined) category.order = entry.order;
    categories.push(category);
  });

  const attributeDefs = [];
  raw.attributeDefs.forEach((entry, index) => {
    if (!isObject(entry)) {
      issues.push(issue("warn", "G-05", `attributeDefs[${index}]`, "attributeDef excluded: not an object"));
      return;
    }
    attributeDefs.push({ ...entry });
  });

  return {
    value: { schemaVersion: raw.schemaVersion, categories, attributeDefs },
    issues,
  };
}

function cleanProduct(entry, index, issues) {
  const path = `products[${index}]`;
  if (
    !isObject(entry) ||
    typeof entry.id !== "string" ||
    !RE.id.test(entry.id) ||
    !isTextValue(entry.name)
  ) {
    issues.push(issue("warn", "G-08", path, "product excluded: invalid id or unresolvable name"));
    return null;
  }

  const product = { id: entry.id, name: entry.name };
  const drop = (field) => {
    issues.push(issue("warn", "G-09", `${path}.${field}`, `${path}.${field} is invalid; field dropped`));
  };

  if (entry.brand !== undefined) {
    if (typeof entry.brand === "string" && entry.brand.length >= 1) product.brand = entry.brand;
    else drop("brand");
  }
  if (entry.desc !== undefined) {
    if (isTextValue(entry.desc)) product.desc = isObject(entry.desc) ? { ...entry.desc } : entry.desc;
    else drop("desc");
  }
  if (entry.category !== undefined) {
    if (typeof entry.category === "string" && RE.categoryId.test(entry.category)) {
      product.category = entry.category;
    } else drop("category");
  }
  if (entry.family !== undefined) {
    if (typeof entry.family === "string" && RE.id.test(entry.family)) product.family = entry.family;
    else drop("family");
  }
  if (entry.attrs !== undefined) {
    if (!isObject(entry.attrs)) {
      drop("attrs");
    } else {
      const attrs = {};
      for (const key of Object.keys(entry.attrs)) {
        const value = entry.attrs[key];
        const validValue =
          (typeof value === "string" && value.length >= 1) ||
          (typeof value === "number" && Number.isFinite(value)) ||
          typeof value === "boolean";
        if (ATTR_KEY_RE.test(key) && validValue) {
          attrs[key] = value;
        } else {
          issues.push(issue("warn", "G-09", `${path}.attrs.${key}`, `${path}.attrs.${key} is invalid; attribute dropped`));
        }
      }
      product.attrs = attrs;
    }
  }
  if (entry.unit !== undefined) {
    if (entry.unit === null || (typeof entry.unit === "string" && /^[a-z]{1,12}$/.test(entry.unit))) {
      product.unit = entry.unit;
    } else drop("unit");
  }
  if (entry.image !== undefined) {
    if (isObject(entry.image) && typeof entry.image.id === "string" && RE.imageId.test(entry.image.id)) {
      const image = { id: entry.image.id };
      if (entry.image.alt !== undefined) {
        if (typeof entry.image.alt === "string" && entry.image.alt.length >= 1) {
          image.alt = entry.image.alt;
        } else {
          issues.push(issue("warn", "G-09", `${path}.image.alt`, `${path}.image.alt is invalid; field dropped`));
        }
      }
      product.image = image;
    } else drop("image");
  }
  return product;
}

function guardCatalogueUnsafe(raw) {
  if (!isObject(raw) || !Array.isArray(raw.products) || !supportedVersion(raw.schemaVersion)) {
    return null;
  }
  const issues = [];
  const products = [];
  let skipped = 0;
  raw.products.forEach((entry, index) => {
    const product = cleanProduct(entry, index, issues);
    if (product === null) skipped += 1;
    else products.push(product);
  });
  return { products, skipped, issues };
}

function guardStockUnsafe(raw) {
  if (!isObject(raw) || !isObject(raw.items) || !supportedVersion(raw.schemaVersion)) {
    return null;
  }
  const issues = [];
  const items = new Map();
  let skipped = 0;
  for (const id of Object.keys(raw.items)) {
    const path = `items.${id}`;
    const entry = raw.items[id];
    if (
      !RE.id.test(id) ||
      !isObject(entry) ||
      !isValidPrice(entry.price) ||
      !STATUSES.includes(entry.a)
    ) {
      skipped += 1;
      issues.push(issue("warn", "G-11", path, `${path} excluded: invalid price or status`));
      continue;
    }
    items.set(id, { price: entry.price, a: entry.a });
  }
  return { items, skipped, issues };
}

export function guardManifest(raw) {
  try {
    return guardManifestUnsafe(raw);
  } catch {
    return {
      value: null,
      issues: [issue("error", "G-02", "", "manifest is not usable")],
    };
  }
}

export function guardTaxonomy(raw) {
  try {
    return guardTaxonomyUnsafe(raw);
  } catch {
    return {
      value: null,
      issues: [issue("error", "G-05", "", "taxonomy is not usable")],
    };
  }
}

export function guardCatalogue(raw) {
  try {
    return guardCatalogueUnsafe(raw);
  } catch {
    return null;
  }
}

export function guardStock(raw) {
  try {
    return guardStockUnsafe(raw);
  } catch {
    return null;
  }
}
