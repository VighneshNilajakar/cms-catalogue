// In-memory catalogue model and visibility rule (Architecture.md 5.4, 6.8-6.9).
// Inputs are the guarded documents (steps 2.3): products/stockItems already
// passed G-08..G-11. Dataset still checks eligibility defensively, resolves
// categories (unknown → __other) and attributes, deduplicates ids before any
// indexing, and never carries a quantity field anywhere in the model.

import { OTHER_CATEGORY_ID, RE, STATUSES } from "./contract.js";
import { formatAttributeValue } from "./format.js";
import { isValidPrice } from "./guards.js";
import { resolveText } from "./i18n.js";

const DIAGNOSTICS_CAP = 200;

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function copyText(value) {
  return isObject(value) ? { ...value } : value;
}

function buildDatasetUnsafe(input) {
  const source = isObject(input) ? input : {};
  const lang = source.lang;
  const defaultLang = source.defaultLang;
  const diagnostics = [];
  const addDiagnostic = (code, where, message) => {
    if (diagnostics.length < DIAGNOSTICS_CAP) {
      diagnostics.push({ code, where, message });
    }
  };

  // Categories: first definition wins; a parent counts only when it exists
  // and is itself top-level, otherwise the category is treated as top-level.
  const taxonomy = isObject(source.taxonomy) ? source.taxonomy : {};
  const categoryById = new Map();
  const rawCategories = Array.isArray(taxonomy.categories) ? taxonomy.categories : [];
  for (const entry of rawCategories) {
    if (!isObject(entry) || typeof entry.id !== "string" || entry.id === "") continue;
    if (categoryById.has(entry.id)) {
      addDiagnostic("duplicate-category", entry.id, `duplicate taxonomy category ${entry.id} ignored`);
      continue;
    }
    categoryById.set(entry.id, {
      id: entry.id,
      name: copyText(entry.name),
      nameText: resolveText(entry.name, lang, defaultLang),
      parent: entry.parent === undefined ? null : entry.parent,
    });
  }
  const effectiveParent = (category) => {
    const parent = categoryById.get(category.parent);
    return isObject(parent) && parent.parent === null ? parent.id : null;
  };
  const topLevel = [];
  const childrenOf = new Map();
  for (const category of categoryById.values()) {
    const parentId = effectiveParent(category);
    if (parentId === null) {
      topLevel.push(category.id);
    } else {
      if (!childrenOf.has(parentId)) childrenOf.set(parentId, []);
      childrenOf.get(parentId).push(category.id);
    }
  }
  const parentOf = (id) => {
    const category = categoryById.get(id);
    return category === undefined ? null : effectiveParent(category);
  };
  const categoryName = (id) => {
    const category = categoryById.get(id);
    return category === undefined ? "" : category.nameText;
  };

  // Attribute definitions by key (first wins).
  const defsByKey = new Map();
  const rawDefs = Array.isArray(taxonomy.attributeDefs) ? taxonomy.attributeDefs : [];
  for (const entry of rawDefs) {
    if (!isObject(entry) || typeof entry.key !== "string" || entry.key === "") continue;
    if (defsByKey.has(entry.key)) {
      addDiagnostic("duplicate-attribute-def", entry.key, `duplicate attributeDef ${entry.key} ignored`);
      continue;
    }
    defsByKey.set(entry.key, { ...entry });
  }

  const products = Array.isArray(source.products) ? source.products : [];
  const stockItems = source.stockItems instanceof Map ? source.stockItems : new Map();
  const catalogueIds = new Set();
  for (const entry of products) {
    if (isObject(entry) && typeof entry.id === "string") catalogueIds.add(entry.id);
  }

  const eligible = [];
  const eligibleById = new Map();
  const seenIds = new Set();
  let hidden = 0;

  for (const entry of products) {
    if (!isObject(entry) || typeof entry.id !== "string" || entry.id === "") {
      hidden += 1;
      continue;
    }
    const id = entry.id;
    if (seenIds.has(id)) {
      hidden += 1;
      addDiagnostic("duplicate-id", id, `duplicate product id ${id} skipped`);
      continue;
    }
    seenIds.add(id);

    const nameText = resolveText(entry.name, lang, defaultLang);
    if (nameText === "") {
      hidden += 1;
      addDiagnostic("invalid-name", id, `product ${id} has no resolvable name`);
      continue;
    }

    const stock = stockItems.get(id);
    if (stock === undefined) {
      hidden += 1;
      addDiagnostic("no-stock-entry", id, `product ${id} has no stock entry`);
      continue;
    }
    if (!isObject(stock) || !isValidPrice(stock.price) || !STATUSES.includes(stock.a)) {
      hidden += 1;
      addDiagnostic("invalid-stock-entry", id, `product ${id} has an invalid stock entry`);
      continue;
    }

    const categoryId =
      typeof entry.category === "string" && categoryById.has(entry.category)
        ? entry.category
        : OTHER_CATEGORY_ID;
    const descText = entry.desc === undefined ? "" : resolveText(entry.desc, lang, defaultLang);

    const attrs = [];
    if (isObject(entry.attrs)) {
      for (const key of Object.keys(entry.attrs)) {
        const def = defsByKey.get(key);
        const label =
          def === undefined ? key : resolveText(def.label, lang, defaultLang) || key;
        attrs.push({
          key,
          label,
          text: formatAttributeValue(def ?? null, entry.attrs[key], null),
          showOnCard: def !== undefined && def.showOnCard === true,
        });
      }
    }

    const product = {
      id,
      name: copyText(entry.name),
      nameText,
      brand: typeof entry.brand === "string" ? entry.brand : null,
      desc: descText === "" ? null : descText,
      categoryId,
      parentId: categoryId === OTHER_CATEGORY_ID ? null : parentOf(categoryId),
      attrs,
      unit: entry.unit ?? null,
      image:
        isObject(entry.image) && typeof entry.image.id === "string" && RE.imageId.test(entry.image.id)
          ? {
              id: entry.image.id,
              alt: typeof entry.image.alt === "string" ? entry.image.alt : null,
            }
          : null,
      price: stock.price,
      status: stock.a,
    };
    eligible.push(product);
    eligibleById.set(id, product);
  }

  let orphanStock = 0;
  for (const id of stockItems.keys()) {
    if (!catalogueIds.has(id)) {
      orphanStock += 1;
      addDiagnostic("orphan-stock", String(id), `stock entry ${String(id)} has no catalogue record`);
    }
  }

  const categories = { topLevel, childrenOf, byId: categoryById, categoryName, parentOf };
  return {
    eligible,
    get: (id) => eligibleById.get(id) ?? null,
    categories,
    categoryName,
    parentOf,
    counts: {
      catalogue: products.length,
      eligible: eligible.length,
      hidden,
      orphanStock,
    },
    diagnostics,
  };
}

function emptyDataset() {
  return {
    eligible: [],
    get: () => null,
    categories: {
      topLevel: [],
      childrenOf: new Map(),
      byId: new Map(),
      categoryName: () => "",
      parentOf: () => null,
    },
    categoryName: () => "",
    parentOf: () => null,
    counts: { catalogue: 0, eligible: 0, hidden: 0, orphanStock: 0 },
    diagnostics: [{ code: "dataset-error", where: "", message: "dataset could not be built" }],
  };
}

export function buildDataset(input) {
  try {
    return buildDatasetUnsafe(input);
  } catch {
    return emptyDataset();
  }
}
