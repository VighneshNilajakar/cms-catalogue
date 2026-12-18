// Language-map resolution and UI string lookup (Architecture.md 5.4, 5.5).
// Text fields are a string or a { lang: text } map; there is no language
// switcher. Missing strings fall back table → key itself, never empty UI.

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstString(values) {
  for (const value of values) {
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

export function resolveText(value, lang, defaultLang) {
  try {
    if (typeof value === "string") return value;
    if (!isPlainObject(value)) return "";
    const candidates = [];
    if (typeof lang === "string") candidates.push(value[lang]);
    if (typeof defaultLang === "string") candidates.push(value[defaultLang]);
    candidates.push(value.en);
    for (const entry of Object.values(value)) candidates.push(entry);
    return firstString(candidates) ?? "";
  } catch {
    return "";
  }
}

// The compiled-in subset of 17.2 used only if cms/i18n/en.json cannot be
// fetched. The JSON file (Phase 4) is the source of truth; values here must
// stay equal to the same keys there.
export const BUILTIN_FALLBACK = Object.freeze({
  staleBanner: "Stock information may be out of date.",
  lastUpdated: "Last updated: {timestamp}",
  lastUpdatedUnknown: "Last updated: unknown",
  loading: "Loading the catalogue…",
  categoryAll: "All categories",
  "availability.in": "In Stock",
  "availability.low": "Few Left",
  "availability.avail": "Available",
  showMore: "Show more",
  noResults: "No products match your search.",
  emptyCatalogue: "No products are listed in this catalogue right now.",
  errorGeneric: "The catalogue could not be loaded.",
  tryAgain: "Try again",
  close: "Close",
  pricePerUnit: "{price} / {unit}",
});

function lookup(table, key) {
  if (!isPlainObject(table)) return undefined;
  const value = table[key];
  return typeof value === "string" ? value : undefined;
}

function pluralTemplate(table, fallbackTable, key, params) {
  // Plural forms are separate keys in en.json ("resultCount.one"/".other");
  // a { one, other } object value is accepted too. n === 1 selects "one".
  const hasCount = typeof params?.n === "number";
  if (hasCount) {
    const suffix = params.n === 1 ? "one" : "other";
    const hit = lookup(table, `${key}.${suffix}`) ?? lookup(fallbackTable, `${key}.${suffix}`);
    if (hit !== undefined) return hit;
  }
  const direct = lookup(table, key) ?? lookup(fallbackTable, key);
  if (direct !== undefined) return direct;
  for (const source of [table, fallbackTable]) {
    if (isPlainObject(source) && isPlainObject(source[key])) {
      const forms = source[key];
      const chosen = params?.n === 1 ? forms.one : forms.other;
      if (typeof chosen === "string") return chosen;
      if (typeof forms.other === "string") return forms.other;
      if (typeof forms.one === "string") return forms.one;
    }
  }
  return undefined;
}

function interpolate(template, params) {
  if (!isPlainObject(params)) return template;
  let out = template;
  for (const name of Object.keys(params)) {
    out = out.split(`{${name}}`).join(String(params[name]));
  }
  return out;
}

export function createStrings(table, fallbackTable) {
  const primary = isPlainObject(table) ? table : {};
  const fallback = isPlainObject(fallbackTable) ? fallbackTable : {};
  return function t(key, params) {
    try {
      if (typeof key !== "string") return "";
      const template = pluralTemplate(primary, fallback, key, params);
      if (template === undefined) return key;
      return interpolate(template, params);
    } catch {
      return typeof key === "string" ? key : "";
    }
  };
}
