// Query pipeline: search composed with availability and category filters
// and sorting (Architecture.md 8.7-8.8, AD-42..44). Pure function over a
// snapshot { dataset, index }; text hits are cached per (snapshot, query).

import { normalize, search } from "./search.js";

// WeakMap<snapshot, Map<normalisedQuery, hits|null>>
const hitsCache = new WeakMap();

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function emptyResult() {
  return {
    ordered: [],
    total: 0,
    counts: new Map(),
    extras: { matchesIgnoringCategory: 0, statusesPresent: new Set() },
  };
}

function availabilitySet(av) {
  if (av === null || av === undefined) return null;
  if (av instanceof Set) return av;
  if (Array.isArray(av)) return new Set(av);
  return null;
}

function makeCollator(locale) {
  try {
    return new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  } catch {
    return new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  }
}

// WeakMap<dataset, Map<"locale|sortKey", eligible[] sorted>>. With no text
// query the order depends only on the dataset, the locale and the effective
// sort, and filtering a sorted list keeps it sorted (every comparator ends
// with id, so the order is total). The full sort therefore runs once per
// (dataset, locale, sort) instead of on every filter change. Cached arrays
// are never handed out: callers always receive a copy.
const orderCache = new WeakMap();

function noQuerySortKey(sort, defaultSort) {
  if (sort === "name" || sort === "price_asc" || sort === "price_desc") return sort;
  return defaultSort;
}

function noQueryComparator(key, byName, byIdAsc) {
  if (key === "price_asc" || key === "price_desc") {
    const direction = key === "price_asc" ? 1 : -1;
    return (a, b) => {
      if (a.price !== b.price) return direction * (a.price - b.price);
      const nameDiff = byName(a, b);
      return nameDiff !== 0 ? nameDiff : byIdAsc(a, b);
    };
  }
  return (a, b) => {
    const diff = byName(a, b);
    return diff !== 0 ? diff : byIdAsc(a, b);
  };
}

function sortedEligible(dataset, key, locale, byName, byIdAsc) {
  let perDataset = orderCache.get(dataset);
  if (perDataset === undefined) {
    perDataset = new Map();
    orderCache.set(dataset, perDataset);
  }
  const cacheKey = `${locale ?? ""}|${key}`;
  let sorted = perDataset.get(cacheKey);
  if (sorted === undefined) {
    sorted = [...dataset.eligible].sort(noQueryComparator(key, byName, byIdAsc));
    perDataset.set(cacheKey, sorted);
  }
  return sorted;
}

function textHits(snapshot, rawQuery) {
  const key = normalize(rawQuery ?? "");
  let perSnapshot = hitsCache.get(snapshot);
  if (perSnapshot === undefined) {
    perSnapshot = new Map();
    hitsCache.set(snapshot, perSnapshot);
  }
  if (!perSnapshot.has(key)) {
    perSnapshot.set(key, search(snapshot.index, rawQuery ?? ""));
  }
  return perSnapshot.get(key);
}

export function runQuery(snapshot, uiState, options) {
  try {
    if (!isObject(snapshot) || !isObject(snapshot.dataset) || !Array.isArray(snapshot.dataset.eligible)) {
      return emptyResult();
    }
    const dataset = snapshot.dataset;
    const ui = isObject(uiState) ? uiState : {};
    const opts = isObject(options) ? options : {};
    const defaultSort =
      opts.defaultSort === "price_asc" || opts.defaultSort === "price_desc" || opts.defaultSort === "name"
        ? opts.defaultSort
        : "name";
    const collator = makeCollator(opts.locale);
    const hasQuery = normalize(ui.q ?? "") !== "";

    // 1. Text hits (null = no text filter: all eligible, catalogue order).
    const hits = hasQuery ? textHits(snapshot, ui.q) : null;
    let pool;
    let presorted = false;
    const scoreById = new Map();
    const byIdAsc = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const byName = (a, b) => collator.compare(a.nameText, b.nameText);
    if (hits === null || hits === undefined) {
      if (hasQuery) {
        pool = [...dataset.eligible];
      } else {
        // No text query: start from the cached sorted order (see above).
        pool = sortedEligible(
          dataset,
          noQuerySortKey(ui.sort ?? null, defaultSort),
          opts.locale,
          byName,
          byIdAsc,
        );
        presorted = true;
      }
    } else {
      pool = [];
      for (const hit of hits) {
        scoreById.set(hit.id, hit.score);
        const product = dataset.get(hit.id);
        if (product !== null && product !== undefined) pool.push(product);
      }
    }

    // 2. Availability filter.
    const av = availabilitySet(ui.av);
    const afterAvail = av === null ? pool : pool.filter((p) => av.has(p.status));

    // 3. Category counts over afterAvail, ignoring the category filter.
    //    A top-level id aggregates its children through parentId.
    const counts = new Map();
    for (const product of afterAvail) {
      counts.set(product.categoryId, (counts.get(product.categoryId) ?? 0) + 1);
      if (product.parentId !== null && product.parentId !== undefined) {
        counts.set(product.parentId, (counts.get(product.parentId) ?? 0) + 1);
      }
    }
    const statusesPresent = new Set(dataset.eligible.map((p) => p.status));

    // 4. Category filter (top-level selection includes its children).
    const cat = ui.cat ?? null;
    const afterCategory =
      cat === null
        ? afterAvail
        : afterAvail.filter((p) => p.categoryId === cat || p.parentId === cat);

    // 5. Sorting (8.7). Every comparator ends with id: never rely on
    //    Array.prototype.sort stability.
    const byRelevance = (a, b) => {
      const diff = (scoreById.get(b.id) ?? 0) - (scoreById.get(a.id) ?? 0);
      if (diff !== 0) return diff;
      const nameDiff = byName(a, b);
      return nameDiff !== 0 ? nameDiff : byIdAsc(a, b);
    };
    const sort = ui.sort ?? null;
    let comparator;
    if (sort === "name") {
      comparator = (a, b) => {
        const diff = byName(a, b);
        if (diff !== 0) return diff;
        return hasQuery ? byRelevance(a, b) : byIdAsc(a, b);
      };
    } else if (sort === "price_asc" || sort === "price_desc") {
      const direction = sort === "price_asc" ? 1 : -1;
      comparator = (a, b) => {
        if (a.price !== b.price) return direction * (a.price - b.price);
        const nameDiff = byName(a, b);
        return nameDiff !== 0 ? nameDiff : byIdAsc(a, b);
      };
    } else if (hasQuery) {
      comparator = byRelevance;
    } else if (defaultSort === "price_asc" || defaultSort === "price_desc") {
      const direction = defaultSort === "price_asc" ? 1 : -1;
      comparator = (a, b) => {
        if (a.price !== b.price) return direction * (a.price - b.price);
        const nameDiff = byName(a, b);
        return nameDiff !== 0 ? nameDiff : byIdAsc(a, b);
      };
    } else {
      comparator = (a, b) => {
        const diff = byName(a, b);
        return diff !== 0 ? diff : byIdAsc(a, b);
      };
    }
    const ordered = presorted ? afterCategory.slice() : [...afterCategory].sort(comparator);

    return {
      ordered,
      total: ordered.length,
      counts,
      extras: {
        matchesIgnoringCategory: afterAvail.length,
        statusesPresent,
      },
    };
  } catch {
    return emptyResult();
  }
}
