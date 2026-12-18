// Search over the eligible set (Architecture.md 8.3-8.6, AD-09, AD-44).
// The only module that imports the vendored MiniSearch. Ranking is
// MiniSearch's score with the fixed §8.4 boosts plus a deterministic
// tie-break (score desc, name collator, id asc) — no custom re-scoring.

import MiniSearch from "../vendor/minisearch/minisearch.js";
import { SEARCH } from "./contract.js";

const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;
const NON_TOKEN_RUN_RE = /[^\p{L}\p{M}\p{N}]+/gu;

export function normalize(input) {
  let s = input === null || input === undefined ? "" : String(input);
  s = s.toLowerCase();
  s = s.normalize("NFD").replace(COMBINING_MARKS_RE, "").normalize("NFC");
  s = s.replace(/['’`]/g, "");
  s = s.replace(NON_TOKEN_RUN_RE, " ");
  return s.trim();
}

export function tokenize(input) {
  return normalize(input)
    .split(" ")
    .filter((token) => token.length > 0);
}

function abortError() {
  const error = new Error("index build aborted");
  error.name = "AbortError";
  return error;
}

function defaultYield() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function makeCollator(locale) {
  try {
    return new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  } catch {
    return new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  }
}

export async function buildIndex(products, options) {
  const opts = typeof options === "object" && options !== null ? options : {};
  const chunkSize =
    Number.isInteger(opts.chunkSize) && opts.chunkSize > 0
      ? opts.chunkSize
      : SEARCH.indexChunkSize;
  const signal = opts.signal;
  const yieldFn = typeof opts.yieldFn === "function" ? opts.yieldFn : defaultYield;

  const docs = [];
  const byId = new Map();
  for (const product of Array.isArray(products) ? products : []) {
    if (typeof product !== "object" || product === null || Array.isArray(product)) continue;
    if (typeof product.id !== "string" || product.id === "") continue;
    if (byId.has(product.id)) continue; // first wins; MiniSearch throws on duplicates
    const name =
      typeof product.nameText === "string"
        ? product.nameText
        : typeof product.name === "string"
          ? product.name
          : "";
    const brand = typeof product.brand === "string" ? product.brand : "";
    const category =
      typeof product.categoryText === "string"
        ? product.categoryText
        : typeof product.category === "string"
          ? product.category
          : "";
    docs.push({ id: product.id, name, brand, category });
    byId.set(product.id, { nameText: name });
  }

  const miniSearch = new MiniSearch({
    idField: "id",
    fields: ["name", "brand", "category"],
    storeFields: [],
    tokenize,
    processTerm: (term) => term,
    searchOptions: {
      prefix: true,
      fuzzy: false,
      combineWith: "AND",
      boost: { ...SEARCH.boost },
    },
  });

  for (let start = 0; start < docs.length; start += chunkSize) {
    if (signal?.aborted) throw abortError();
    miniSearch.addAll(docs.slice(start, start + chunkSize));
    if (start + chunkSize < docs.length) {
      await yieldFn();
      if (signal?.aborted) throw abortError();
    }
  }

  return { miniSearch, byId, collator: makeCollator(opts.locale) };
}

export function search(index, rawQuery) {
  if (typeof index !== "object" || index === null || !index.miniSearch) return [];
  const tokens = [...new Set(tokenize(rawQuery))]
    .slice(0, SEARCH.maxTokens)
    .map((token) => token.slice(0, SEARCH.maxTokenLength));
  if (tokens.length === 0) return null;
  const hits = index.miniSearch.search(tokens.join(" ")).map((hit) => ({
    id: hit.id,
    score: hit.score,
  }));
  const collator = index.collator ?? makeCollator(undefined);
  const nameOf = (id) => index.byId?.get(id)?.nameText ?? "";
  hits.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    const byName = collator.compare(nameOf(a.id), nameOf(b.id));
    if (byName !== 0) return byName;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });
  return hits;
}
