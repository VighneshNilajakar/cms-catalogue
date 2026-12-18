// Validates the single site configuration file (Architecture.md 5.4, 6.2, AD-26).
// Mandatory keys (schemaVersion, paths.data) are fatal with no default; optional
// keys fall back to CONFIG_DEFAULTS with a warning issue. Never throws.

import {
  CONFIG_DEFAULTS,
  ERROR_CODES,
  RE,
  SCHEMA_VERSIONS_SUPPORTED,
} from "./contract.js";

// Patterns used only here (theme values and locale have no PATTERN entry;
// they mirror schemas/site-config.v1.json).
const LOCALE_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const LENGTH_RE = /^[0-9]{1,2}(px|rem)$/;
const FONT_RE = /^[A-Za-z0-9 ,'"_-]{1,200}$/;

const THEME_COLOR_KEYS = ["primary", "accent", "bg", "surface", "text", "muted", "border"];
const THEME_LENGTH_KEYS = ["radius", "gap"];
const SORTS = ["name", "price_asc", "price_desc"];

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fatal(code, path, message) {
  return { ok: false, error: { code, path, message } };
}

function loadConfigSectionsUnsafe(raw) {
  const issues = [];
  const unknown = [];
  const warn = (path, message) => {
    issues.push({ level: "warn", path, message });
  };
  const noteUnknown = (name) => {
    unknown.push(name);
  };

  if (!isObject(raw)) {
    return fatal(ERROR_CODES.CONFIG_INVALID, "", "configuration is not an object");
  }

  // Mandatory: schemaVersion.
  if (!Number.isInteger(raw.schemaVersion)) {
    return fatal(
      ERROR_CODES.CONFIG_INVALID,
      "schemaVersion",
      "schemaVersion is mandatory and must be an integer",
    );
  }
  if (!SCHEMA_VERSIONS_SUPPORTED.includes(raw.schemaVersion)) {
    return fatal(
      ERROR_CODES.SCHEMA_UNSUPPORTED,
      "schemaVersion",
      "configuration schemaVersion is not supported",
    );
  }

  // Mandatory: paths.data. No default is ever substituted (AD-26).
  if (!isObject(raw.paths)) {
    return fatal(ERROR_CODES.CONFIG_INVALID, "paths.data", "paths.data is mandatory");
  }
  for (const key of Object.keys(raw.paths)) {
    if (key !== "data" && key !== "imageOrigins") noteUnknown(`paths.${key}`);
  }
  const data = raw.paths.data;
  if (typeof data !== "string" || !RE.originPath.test(data)) {
    return fatal(
      ERROR_CODES.CONFIG_INVALID,
      "paths.data",
      "paths.data is mandatory and must be a same-origin directory path",
    );
  }

  const knownTop = ["schemaVersion", "paths", "ui", "search", "catalogue", "behaviour", "features"];
  for (const key of Object.keys(raw)) {
    if (!knownTop.includes(key)) noteUnknown(key);
  }

  function optSection(name, allowedKeys) {
    const value = raw[name];
    if (value === undefined) return {};
    if (!isObject(value)) {
      warn(name, `${name} must be an object; defaults used`);
      return {};
    }
    for (const key of Object.keys(value)) {
      if (!allowedKeys.includes(key)) noteUnknown(`${name}.${key}`);
    }
    return value;
  }

  function boolValue(section, key, fallback, path) {
    const value = section[key];
    if (value === undefined) return fallback;
    if (typeof value === "boolean") return value;
    warn(path, `${path} must be a boolean; default used`);
    return fallback;
  }

  function intValue(section, key, fallback, path, min, max) {
    const value = section[key];
    if (value === undefined) return fallback;
    if (Number.isInteger(value) && value >= min && value <= max) return value;
    warn(path, `${path} must be an integer from ${min} to ${max}; default used`);
    return fallback;
  }

  // paths.imageOrigins: invalid entries are dropped (stricter), never added.
  let imageOrigins = [];
  const rawOrigins = raw.paths.imageOrigins;
  if (rawOrigins !== undefined) {
    if (!Array.isArray(rawOrigins)) {
      warn("paths.imageOrigins", "paths.imageOrigins must be an array; default used");
    } else {
      let dropped = false;
      for (const entry of rawOrigins) {
        if (typeof entry === "string" && RE.httpsOrigin.test(entry)) {
          if (!imageOrigins.includes(entry)) imageOrigins.push(entry);
          else dropped = true;
        } else {
          dropped = true;
        }
      }
      if (dropped) {
        warn("paths.imageOrigins", "invalid imageOrigins entries dropped");
      }
    }
  }

  // ui
  const uiRaw = optSection("ui", [
    "businessName",
    "locale",
    "defaultLang",
    "timezone",
    "showBrand",
    "showAvailabilityBadge",
    "showDescriptionOnCard",
    "showUndeclaredAttrs",
    "theme",
  ]);
  const uiDefaults = CONFIG_DEFAULTS.ui;

  let businessName;
  if (uiRaw.businessName !== undefined) {
    if (
      typeof uiRaw.businessName === "string" &&
      uiRaw.businessName.length >= 1 &&
      uiRaw.businessName.length <= 80
    ) {
      businessName = uiRaw.businessName;
    } else {
      warn("ui.businessName", "ui.businessName must be 1 to 80 characters; ignored");
    }
  }

  let locale = uiDefaults.locale;
  if (uiRaw.locale !== undefined) {
    if (typeof uiRaw.locale === "string" && LOCALE_RE.test(uiRaw.locale)) {
      locale = uiRaw.locale;
    } else {
      warn("ui.locale", "ui.locale is invalid; default used");
    }
  }

  let defaultLang = uiDefaults.defaultLang;
  if (uiRaw.defaultLang !== undefined) {
    if (typeof uiRaw.defaultLang === "string" && RE.lang.test(uiRaw.defaultLang)) {
      defaultLang = uiRaw.defaultLang;
    } else {
      warn("ui.defaultLang", "ui.defaultLang is invalid; default used");
    }
  }

  let timezone = uiDefaults.timezone;
  if (uiRaw.timezone !== undefined) {
    let valid = false;
    if (
      typeof uiRaw.timezone === "string" &&
      uiRaw.timezone.length >= 1 &&
      uiRaw.timezone.length <= 64
    ) {
      try {
        new Intl.DateTimeFormat("en", { timeZone: uiRaw.timezone });
        valid = true;
      } catch {
        valid = false;
      }
    }
    if (valid) {
      timezone = uiRaw.timezone;
    } else {
      warn("ui.timezone", "ui.timezone is invalid; default used");
    }
  }

  const theme = {};
  if (uiRaw.theme !== undefined) {
    if (!isObject(uiRaw.theme)) {
      warn("ui.theme", "ui.theme must be an object; theme values dropped");
    } else {
      for (const key of Object.keys(uiRaw.theme)) {
        const value = uiRaw.theme[key];
        const path = `ui.theme.${key}`;
        if (THEME_COLOR_KEYS.includes(key)) {
          if (typeof value === "string" && COLOR_RE.test(value)) theme[key] = value;
          else warn(path, `${path} must be a #RGB or #RRGGBB colour; dropped`);
        } else if (THEME_LENGTH_KEYS.includes(key)) {
          if (typeof value === "string" && LENGTH_RE.test(value)) theme[key] = value;
          else warn(path, `${path} must be a length such as 10px or 1rem; dropped`);
        } else if (key === "font") {
          if (typeof value === "string" && FONT_RE.test(value)) theme[key] = value;
          else warn(path, `${path} contains unsupported characters; dropped`);
        } else {
          warn(path, `${path} is not a known theme key; dropped`);
        }
      }
    }
  }

  const ui = {
    locale,
    defaultLang,
    timezone,
    showBrand: boolValue(uiRaw, "showBrand", uiDefaults.showBrand, "ui.showBrand"),
    showAvailabilityBadge: boolValue(
      uiRaw,
      "showAvailabilityBadge",
      uiDefaults.showAvailabilityBadge,
      "ui.showAvailabilityBadge",
    ),
    showDescriptionOnCard: boolValue(
      uiRaw,
      "showDescriptionOnCard",
      uiDefaults.showDescriptionOnCard,
      "ui.showDescriptionOnCard",
    ),
    showUndeclaredAttrs: boolValue(
      uiRaw,
      "showUndeclaredAttrs",
      uiDefaults.showUndeclaredAttrs,
      "ui.showUndeclaredAttrs",
    ),
    theme,
  };
  if (businessName !== undefined) ui.businessName = businessName;

  // search
  const searchRaw = optSection("search", ["debounceMs"]);
  const search = {
    debounceMs: intValue(
      searchRaw,
      "debounceMs",
      CONFIG_DEFAULTS.search.debounceMs,
      "search.debounceMs",
      0,
      1000,
    ),
  };

  // catalogue
  const catalogueRaw = optSection("catalogue", ["pageSize", "defaultSort", "categoryOrder"]);
  const catalogueDefaults = CONFIG_DEFAULTS.catalogue;
  let defaultSort = catalogueDefaults.defaultSort;
  if (catalogueRaw.defaultSort !== undefined) {
    if (SORTS.includes(catalogueRaw.defaultSort)) {
      defaultSort = catalogueRaw.defaultSort;
    } else {
      warn("catalogue.defaultSort", "catalogue.defaultSort is invalid; default used");
    }
  }
  let categoryOrder = null;
  if (catalogueRaw.categoryOrder !== undefined && catalogueRaw.categoryOrder !== null) {
    const value = catalogueRaw.categoryOrder;
    const valid =
      Array.isArray(value) &&
      value.length <= 200 &&
      value.every((entry) => typeof entry === "string" && RE.categoryId.test(entry)) &&
      new Set(value).size === value.length;
    if (valid) {
      categoryOrder = [...value];
    } else {
      warn("catalogue.categoryOrder", "catalogue.categoryOrder is invalid; default used");
    }
  }
  const catalogue = {
    pageSize: intValue(
      catalogueRaw,
      "pageSize",
      catalogueDefaults.pageSize,
      "catalogue.pageSize",
      6,
      96,
    ),
    defaultSort,
    categoryOrder,
  };

  // behaviour
  const behaviourRaw = optSection("behaviour", [
    "staleAfterHours",
    "lockPageScroll",
    "updateCheckMinutes",
  ]);
  const behaviourDefaults = CONFIG_DEFAULTS.behaviour;
  let staleAfterHours = behaviourDefaults.staleAfterHours;
  if (behaviourRaw.staleAfterHours !== undefined) {
    const value = behaviourRaw.staleAfterHours;
    if (typeof value === "number" && Number.isFinite(value) && value >= 1 && value <= 720) {
      staleAfterHours = value;
    } else {
      warn("behaviour.staleAfterHours", "behaviour.staleAfterHours is invalid; default used");
    }
  }
  const behaviour = {
    staleAfterHours,
    lockPageScroll: boolValue(
      behaviourRaw,
      "lockPageScroll",
      behaviourDefaults.lockPageScroll,
      "behaviour.lockPageScroll",
    ),
    updateCheckMinutes: intValue(
      behaviourRaw,
      "updateCheckMinutes",
      behaviourDefaults.updateCheckMinutes,
      "behaviour.updateCheckMinutes",
      5,
      1440,
    ),
  };

  // features (reserved; whatsappOrder is const false in the schema)
  const featuresRaw = optSection("features", ["whatsappOrder"]);
  if (
    featuresRaw.whatsappOrder !== undefined &&
    featuresRaw.whatsappOrder !== CONFIG_DEFAULTS.features.whatsappOrder
  ) {
    warn("features.whatsappOrder", "features.whatsappOrder is reserved and must be false");
  }
  const features = { whatsappOrder: CONFIG_DEFAULTS.features.whatsappOrder };

  if (unknown.length > 0) {
    warn("$", `unknown keys ignored: ${unknown.join(", ")}`);
  }

  return {
    ok: true,
    sections: {
      paths: { data, imageOrigins },
      ui,
      search,
      catalogue,
      behaviour,
      features,
    },
    issues,
  };
}

export function loadConfigSections(raw) {
  try {
    return loadConfigSectionsUnsafe(raw);
  } catch {
    return fatal(ERROR_CODES.CONFIG_INVALID, "", "configuration is not usable");
  }
}
