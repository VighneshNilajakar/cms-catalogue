// URL state and history decisions (Architecture.md 5.4, 12.1-12.3.1).
// Decisions only: this module never touches the History API, never reads or
// writes history.state, and can never return a back/forward/go action.
// Writing keeps every non-CMS segment byte-for-byte and re-appends the five
// owned parameters in fixed order with defaults omitted.

import { OTHER_CATEGORY_ID, PARAMS, RE, STATUSES } from "./contract.js";

const SORTS = ["name", "price_asc", "price_desc"];
const PARAM_ORDER = ["q", "cat", "av", "sort", "product"];
const PARAM_NAMES = new Set(PARAM_ORDER.map((key) => PARAMS[key]));

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function defaultState() {
  return { q: "", cat: null, av: null, sort: null, product: null };
}

function decodePart(raw) {
  const spaced = raw.replace(/\+/g, " ");
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

function segmentName(segment) {
  const eq = segment.indexOf("=");
  return decodePart(eq === -1 ? segment : segment.slice(0, eq));
}

function searchSegments(search) {
  if (typeof search !== "string") return [];
  const raw = search.startsWith("?") ? search.slice(1) : search;
  if (raw === "") return [];
  return raw.split("&").filter((segment) => segment !== "");
}

function firstValues(search) {
  const found = new Map();
  for (const segment of searchSegments(search)) {
    const name = segmentName(segment);
    if (!PARAM_NAMES.has(name) || found.has(name)) continue;
    const eq = segment.indexOf("=");
    found.set(name, decodePart(eq === -1 ? "" : segment.slice(eq + 1)));
  }
  return found;
}

function normalizeState(candidate, known) {
  const state = defaultState();
  const source = isObject(candidate) ? candidate : {};

  const q = typeof source.q === "string" ? source.q.trim().slice(0, 80) : "";
  state.q = q;

  if (typeof source.cat === "string" && source.cat !== "") {
    const knownIds = known && known.categoryIds instanceof Set ? known.categoryIds : null;
    if (source.cat === OTHER_CATEGORY_ID || knownIds === null || knownIds.has(source.cat)) {
      if (source.cat === OTHER_CATEGORY_ID || RE.categoryId.test(source.cat)) {
        state.cat = source.cat;
      }
    }
  }

  const avInput =
    source.av instanceof Set ? [...source.av] : Array.isArray(source.av) ? source.av : null;
  if (avInput !== null) {
    const picked = new Set(avInput.filter((entry) => STATUSES.includes(entry)));
    const allOn = STATUSES.every((status) => picked.has(status));
    state.av = picked.size === 0 || allOn ? null : picked;
  }

  if (SORTS.includes(source.sort)) state.sort = source.sort;

  if (typeof source.product === "string" && RE.id.test(source.product)) {
    const knownIds = known && known.productIds instanceof Set ? known.productIds : null;
    if (knownIds === null || knownIds.has(source.product)) {
      state.product = source.product;
    }
  }
  return state;
}

export function parseUrlState(search, known) {
  try {
    const values = firstValues(search);
    const candidate = {
      q: values.get(PARAMS.q) ?? "",
      cat: values.get(PARAMS.cat) ?? null,
      av: null,
      sort: values.get(PARAMS.sort) ?? null,
      product: values.get(PARAMS.product) ?? null,
    };
    const rawAv = values.get(PARAMS.av);
    if (rawAv !== undefined && rawAv !== "") {
      candidate.av = rawAv.split(",");
    }
    return normalizeState(candidate, known);
  } catch {
    return defaultState();
  }
}

export function buildUrl(parts, state) {
  const safeParts = isObject(parts) ? parts : {};
  const pathname = typeof safeParts.pathname === "string" ? safeParts.pathname : "";
  const hash = typeof safeParts.hash === "string" ? safeParts.hash : "";
  try {
    const normalized = normalizeState(state, null);
    const kept = searchSegments(safeParts.search).filter(
      (segment) => !PARAM_NAMES.has(segmentName(segment)),
    );
    const appended = [];
    if (normalized.q !== "") {
      appended.push(`${PARAMS.q}=${encodeURIComponent(normalized.q)}`);
    }
    if (normalized.cat !== null) {
      appended.push(`${PARAMS.cat}=${encodeURIComponent(normalized.cat)}`);
    }
    if (normalized.av !== null) {
      const joined = STATUSES.filter((status) => normalized.av.has(status)).join(",");
      appended.push(`${PARAMS.av}=${encodeURIComponent(joined)}`);
    }
    if (normalized.sort !== null) {
      appended.push(`${PARAMS.sort}=${encodeURIComponent(normalized.sort)}`);
    }
    if (normalized.product !== null) {
      appended.push(`${PARAMS.product}=${encodeURIComponent(normalized.product)}`);
    }
    const segments = [...kept, ...appended];
    return `${pathname}${segments.length > 0 ? `?${segments.join("&")}` : ""}${hash}`;
  } catch {
    return `${pathname}${hash}`;
  }
}

function sameAvailability(a, b) {
  const norm = (av) => {
    if (av === null || av === undefined) return null;
    const set = av instanceof Set ? av : new Set(Array.isArray(av) ? av : []);
    return STATUSES.every((status) => set.has(status)) ? null : set;
  };
  const left = norm(a);
  const right = norm(b);
  if (left === null || right === null) return left === right;
  if (left.size !== right.size) return false;
  for (const entry of left) if (!right.has(entry)) return false;
  return true;
}

export function historyAction(prev, next) {
  try {
    const before = isObject(prev) ? prev : defaultState();
    const after = isObject(next) ? next : defaultState();
    const beforeProduct = before.product ?? null;
    const afterProduct = after.product ?? null;

    const unchanged =
      (before.q ?? "") === (after.q ?? "") &&
      (before.cat ?? null) === (after.cat ?? null) &&
      sameAvailability(before.av ?? null, after.av ?? null) &&
      (before.sort ?? null) === (after.sort ?? null) &&
      beforeProduct === afterProduct;
    if (unchanged) return "none";

    // Dialog open/close dominates (12.3): opening pushes, closing by control
    // replaces the current entry removing only cms-product. Never navigates.
    if (beforeProduct !== afterProduct) {
      return afterProduct === null ? "replace" : "push";
    }
    if (
      (before.cat ?? null) !== (after.cat ?? null) ||
      !sameAvailability(before.av ?? null, after.av ?? null) ||
      (before.sort ?? null) !== (after.sort ?? null)
    ) {
      return "push";
    }
    return "replace";
  } catch {
    return "none";
  }
}
