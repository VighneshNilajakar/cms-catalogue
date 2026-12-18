// Shared runtime constants (Architecture.md 5.4, AD-27).
// Leaf module: imports nothing. Mirrored by schemas/; a parity test
// (tests/unit/contract.test.mjs) prevents drift.

export const SCHEMA_VERSIONS_SUPPORTED = Object.freeze([1]);

export const PATTERN = Object.freeze({
  id: "^[A-Za-z0-9_-]{1,64}$",
  categoryId: "^[a-z0-9][a-z0-9-]{0,39}$",
  imageId: "^[0-9a-f]{16}$",
  isoTimestamp:
    "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,3})?(Z|[+-][0-9]{2}:[0-9]{2})$",
  originPath: "^/(?!.*\\.\\.)([A-Za-z0-9._-]+/)*$",
  httpsOrigin: "^https://[a-z0-9.-]+(:[0-9]{1,5})?$",
  httpsBase: "^https://[a-z0-9.-]+(:[0-9]{1,5})?/(?!.*\\.\\.)([A-Za-z0-9._-]+/)*$",
  lang: "^[a-z]{2,3}$",
  dataFile: "^/(?!.*\\.\\.)([A-Za-z0-9._-]+/)*$",
  taxonomyFile: "^taxonomy\\.[0-9a-f]{8}\\.json$",
  catalogFile: "^catalog\\.[0-9a-f]{8}\\.json$",
  stockFile: "^stock\\.[0-9a-f]{8}\\.json$",
});

export const RE = Object.freeze({
  id: new RegExp(PATTERN.id),
  categoryId: new RegExp(PATTERN.categoryId),
  imageId: new RegExp(PATTERN.imageId),
  isoTimestamp: new RegExp(PATTERN.isoTimestamp),
  originPath: new RegExp(PATTERN.originPath),
  httpsOrigin: new RegExp(PATTERN.httpsOrigin),
  httpsBase: new RegExp(PATTERN.httpsBase),
  lang: new RegExp(PATTERN.lang),
  dataFile: new RegExp(PATTERN.dataFile),
  taxonomyFile: new RegExp(PATTERN.taxonomyFile),
  catalogFile: new RegExp(PATTERN.catalogFile),
  stockFile: new RegExp(PATTERN.stockFile),
});

export const STATUSES = Object.freeze(["in", "low", "avail"]);

export const LIMITS = Object.freeze({
  MAX_NAME_LENGTH: 200,
  MIN_PRICE: 0.01,
  MAX_PRICE: 10000000,
  SUPPORTED_MAX_PRODUCTS: 10000,
});

// The error codes of 5.3.
export const ERROR_CODES = Object.freeze({
  BROWSER_UNSUPPORTED: "E_BROWSER_UNSUPPORTED",
  MULTIPLE_INSTANCES: "E_MULTIPLE_INSTANCES",
  CONFIG_FETCH: "E_CONFIG_FETCH",
  CONFIG_INVALID: "E_CONFIG_INVALID",
  MANIFEST_FETCH: "E_MANIFEST_FETCH",
  MANIFEST_INVALID: "E_MANIFEST_INVALID",
  SCHEMA_UNSUPPORTED: "E_SCHEMA_UNSUPPORTED",
  TAXONOMY_FETCH: "E_TAXONOMY_FETCH",
  TAXONOMY_INVALID: "E_TAXONOMY_INVALID",
  CATALOG_FETCH: "E_CATALOG_FETCH",
  CATALOG_INVALID: "E_CATALOG_INVALID",
  STOCK_FETCH: "E_STOCK_FETCH",
  STOCK_INVALID: "E_STOCK_INVALID",
  INDEX: "E_INDEX",
  RENDER: "E_RENDER",
  STRINGS_FETCH: "E_STRINGS_FETCH",
  REFRESH_FAILED: "E_REFRESH_FAILED",
});

// Optional-key defaults of 6.2. Mandatory keys have no default by design:
// paths.data is deliberately absent and must never be guessed (AD-26).
export const CONFIG_DEFAULTS = Object.freeze({
  paths: Object.freeze({
    imageOrigins: Object.freeze([]),
  }),
  ui: Object.freeze({
    locale: "en-IN",
    defaultLang: "en",
    timezone: "Asia/Kolkata",
    showBrand: true,
    showAvailabilityBadge: true,
    showDescriptionOnCard: false,
    showUndeclaredAttrs: false,
    theme: Object.freeze({}),
  }),
  search: Object.freeze({
    debounceMs: 130,
  }),
  catalogue: Object.freeze({
    pageSize: 24,
    defaultSort: "name",
    categoryOrder: null,
  }),
  behaviour: Object.freeze({
    staleAfterHours: 36,
    lockPageScroll: true,
    updateCheckMinutes: 30,
  }),
  features: Object.freeze({
    whatsappOrder: false,
  }),
});

export const PARAMS = Object.freeze({
  q: "cms_q",
  cat: "cms_cat",
  av: "cms_av",
  sort: "cms_sort",
  product: "cms-product",
});

export const OTHER_CATEGORY_ID = "__other";

export const FETCH = Object.freeze({
  timeoutMs: 15000,
  retryDelayMs: 800,
});

export const FRESHNESS = Object.freeze({
  futureToleranceMs: 300000,
  defaultThresholdHours: 36,
});

export const SEARCH = Object.freeze({
  maxTokens: 8,
  maxTokenLength: 40,
  boost: Object.freeze({
    name: 3,
    brand: 2,
    category: 1,
  }),
  indexChunkSize: 500,
});
