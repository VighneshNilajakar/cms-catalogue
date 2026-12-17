import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfigSections } from "../../cms/src/core/config.js";
import { CONFIG_DEFAULTS } from "../../cms/src/core/contract.js";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function base() {
  return { schemaVersion: 1, paths: { data: "/data/" } };
}

function warnPaths(result) {
  return result.issues.map((issue) => issue.path);
}

function setKey(raw, section, key, value) {
  if (section === null) {
    raw[key] = value;
  } else {
    if (raw[section] === undefined) raw[section] = {};
    raw[section][key] = value;
  }
  return raw;
}

test("minimal valid config takes every documented default (6.2)", () => {
  const result = loadConfigSections(base());
  assert.equal(result.ok, true);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.sections, {
    paths: { data: "/data/", imageOrigins: [] },
    ui: {
      locale: "en-IN",
      defaultLang: "en",
      timezone: "Asia/Kolkata",
      showBrand: true,
      showAvailabilityBadge: true,
      showDescriptionOnCard: false,
      showUndeclaredAttrs: false,
      theme: {},
    },
    search: { debounceMs: 130 },
    catalogue: { pageSize: 24, defaultSort: "name", categoryOrder: null },
    behaviour: { staleAfterHours: 36, lockPageScroll: true, updateCheckMinutes: 30 },
    features: { whatsappOrder: false },
  });
  assert.equal(result.sections.ui.businessName, undefined);
});

test("fully specified valid config is preserved", () => {
  const raw = {
    schemaVersion: 1,
    paths: { data: "/catalogue/data/", imageOrigins: ["https://cdn.example.com:8443"] },
    ui: {
      businessName: "Sunrise Kirana",
      locale: "kn-IN",
      defaultLang: "kn",
      timezone: "UTC",
      showBrand: false,
      showAvailabilityBadge: false,
      showDescriptionOnCard: true,
      showUndeclaredAttrs: true,
      theme: { primary: "#1b6e3c", radius: "10px", gap: "1rem", font: "Arial, sans-serif" },
    },
    search: { debounceMs: 0 },
    catalogue: { pageSize: 96, defaultSort: "price_desc", categoryOrder: ["snacks", "drinks"] },
    behaviour: { staleAfterHours: 720, lockPageScroll: false, updateCheckMinutes: 1440 },
    features: { whatsappOrder: false },
  };
  const result = loadConfigSections(raw);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.issues, []);
  assert.equal(result.sections.paths.data, "/catalogue/data/");
  assert.deepEqual(result.sections.paths.imageOrigins, ["https://cdn.example.com:8443"]);
  assert.equal(result.sections.ui.businessName, "Sunrise Kirana");
  assert.equal(result.sections.ui.locale, "kn-IN");
  assert.equal(result.sections.ui.defaultLang, "kn");
  assert.equal(result.sections.ui.timezone, "UTC");
  assert.equal(result.sections.ui.showBrand, false);
  assert.deepEqual(result.sections.ui.theme, {
    primary: "#1b6e3c",
    radius: "10px",
    gap: "1rem",
    font: "Arial, sans-serif",
  });
  assert.equal(result.sections.search.debounceMs, 0);
  assert.equal(result.sections.catalogue.pageSize, 96);
  assert.equal(result.sections.catalogue.defaultSort, "price_desc");
  assert.deepEqual(result.sections.catalogue.categoryOrder, ["snacks", "drinks"]);
  assert.equal(result.sections.behaviour.staleAfterHours, 720);
  assert.equal(result.sections.behaviour.lockPageScroll, false);
  assert.equal(result.sections.behaviour.updateCheckMinutes, 1440);
});

test("mandatory failures are fatal with the specified code and no sections", () => {
  const cases = [
    [null, "E_CONFIG_INVALID", ""],
    [[], "E_CONFIG_INVALID", ""],
    ["config", "E_CONFIG_INVALID", ""],
    [42, "E_CONFIG_INVALID", ""],
    [{}, "E_CONFIG_INVALID", "schemaVersion"],
    [{ schemaVersion: "1", paths: { data: "/data/" } }, "E_CONFIG_INVALID", "schemaVersion"],
    [{ schemaVersion: 1.5, paths: { data: "/data/" } }, "E_CONFIG_INVALID", "schemaVersion"],
    [{ schemaVersion: null, paths: { data: "/data/" } }, "E_CONFIG_INVALID", "schemaVersion"],
    [{ schemaVersion: 2, paths: { data: "/data/" } }, "E_SCHEMA_UNSUPPORTED", "schemaVersion"],
    [{ schemaVersion: 0, paths: { data: "/data/" } }, "E_SCHEMA_UNSUPPORTED", "schemaVersion"],
    [{ schemaVersion: -1, paths: { data: "/data/" } }, "E_SCHEMA_UNSUPPORTED", "schemaVersion"],
    [{ schemaVersion: 1 }, "E_CONFIG_INVALID", "paths.data"],
    [{ schemaVersion: 1, paths: {} }, "E_CONFIG_INVALID", "paths.data"],
    [{ schemaVersion: 1, paths: { data: 42 } }, "E_CONFIG_INVALID", "paths.data"],
    [{ schemaVersion: 1, paths: { data: "data/" } }, "E_CONFIG_INVALID", "paths.data"],
    [{ schemaVersion: 1, paths: { data: "//evil.com/" } }, "E_CONFIG_INVALID", "paths.data"],
    [{ schemaVersion: 1, paths: { data: "/../secret/" } }, "E_CONFIG_INVALID", "paths.data"],
    [
      { schemaVersion: 1, paths: { data: "/data/../secret/" } },
      "E_CONFIG_INVALID",
      "paths.data",
    ],
  ];
  for (const [raw, code, path] of cases) {
    const result = loadConfigSections(raw);
    assert.equal(result.ok, false, JSON.stringify(raw));
    assert.equal(result.error.code, code, JSON.stringify(raw));
    assert.equal(result.error.path, path, JSON.stringify(raw));
    assert.equal(result.sections, undefined);
  }
});

test("a mandatory failure never yields a default dataset location (AD-26)", () => {
  const result = loadConfigSections({ schemaVersion: 1 });
  assert.equal(result.ok, false);
  assert.equal(JSON.stringify(result).includes("/data/"), false);
  assert.equal(CONFIG_DEFAULTS.paths.data, undefined);
});

test("never throws on hostile input", () => {
  const throwing = {};
  Object.defineProperty(throwing, "schemaVersion", {
    enumerable: true,
    get() {
      throw new Error("boom");
    },
  });
  assert.equal(loadConfigSections(throwing).ok, false);
  const nested = base();
  nested.ui = {
    get locale() {
      throw new Error("boom");
    },
  };
  assert.equal(loadConfigSections(nested).ok, false);
});

test("each optional key: invalid value falls back to its default with a warning", () => {
  const cases = [
    // [section, key, invalid value, section out, key out, expected default, warn path]
    ["ui", "locale", "EN_us!", "ui", "locale", "en-IN", "ui.locale"],
    ["ui", "defaultLang", "english", "ui", "defaultLang", "en", "ui.defaultLang"],
    ["ui", "timezone", "Not/AZone", "ui", "timezone", "Asia/Kolkata", "ui.timezone"],
    ["ui", "timezone", "", "ui", "timezone", "Asia/Kolkata", "ui.timezone"],
    ["ui", "showBrand", "yes", "ui", "showBrand", true, "ui.showBrand"],
    ["ui", "showAvailabilityBadge", 1, "ui", "showAvailabilityBadge", true, "ui.showAvailabilityBadge"],
    [
      "ui",
      "showDescriptionOnCard",
      "true",
      "ui",
      "showDescriptionOnCard",
      false,
      "ui.showDescriptionOnCard",
    ],
    [
      "ui",
      "showUndeclaredAttrs",
      null,
      "ui",
      "showUndeclaredAttrs",
      false,
      "ui.showUndeclaredAttrs",
    ],
    ["search", "debounceMs", -1, "search", "debounceMs", 130, "search.debounceMs"],
    ["search", "debounceMs", 1001, "search", "debounceMs", 130, "search.debounceMs"],
    ["search", "debounceMs", 1.5, "search", "debounceMs", 130, "search.debounceMs"],
    ["search", "debounceMs", "130", "search", "debounceMs", 130, "search.debounceMs"],
    ["catalogue", "pageSize", 5, "catalogue", "pageSize", 24, "catalogue.pageSize"],
    ["catalogue", "pageSize", 97, "catalogue", "pageSize", 24, "catalogue.pageSize"],
    ["catalogue", "pageSize", 24.5, "catalogue", "pageSize", 24, "catalogue.pageSize"],
    ["catalogue", "defaultSort", "price", "catalogue", "defaultSort", "name", "catalogue.defaultSort"],
    ["catalogue", "categoryOrder", ["Bad ID"], "catalogue", "categoryOrder", null, "catalogue.categoryOrder"],
    [
      "catalogue",
      "categoryOrder",
      ["snacks", "snacks"],
      "catalogue",
      "categoryOrder",
      null,
      "catalogue.categoryOrder",
    ],
    [
      "behaviour",
      "staleAfterHours",
      0,
      "behaviour",
      "staleAfterHours",
      36,
      "behaviour.staleAfterHours",
    ],
    [
      "behaviour",
      "staleAfterHours",
      721,
      "behaviour",
      "staleAfterHours",
      36,
      "behaviour.staleAfterHours",
    ],
    [
      "behaviour",
      "staleAfterHours",
      Number.NaN,
      "behaviour",
      "staleAfterHours",
      36,
      "behaviour.staleAfterHours",
    ],
    [
      "behaviour",
      "lockPageScroll",
      "false",
      "behaviour",
      "lockPageScroll",
      true,
      "behaviour.lockPageScroll",
    ],
    [
      "behaviour",
      "updateCheckMinutes",
      4,
      "behaviour",
      "updateCheckMinutes",
      30,
      "behaviour.updateCheckMinutes",
    ],
    [
      "behaviour",
      "updateCheckMinutes",
      1441,
      "behaviour",
      "updateCheckMinutes",
      30,
      "behaviour.updateCheckMinutes",
    ],
    ["features", "whatsappOrder", true, "features", "whatsappOrder", false, "features.whatsappOrder"],
  ];
  for (const [section, key, value, outSection, outKey, expected, path] of cases) {
    const raw = setKey(base(), section, key, value);
    const result = loadConfigSections(raw);
    assert.equal(result.ok, true, `${section}.${key}`);
    assert.equal(result.sections[outSection][outKey], expected, `${section}.${key}=${String(value)}`);
    assert.ok(warnPaths(result).includes(path), `${path} warning for ${section}.${key}`);
  }
});

test("boundary values of optional keys are accepted without warnings", () => {
  const valid = [
    ["search", "debounceMs", 0],
    ["search", "debounceMs", 1000],
    ["catalogue", "pageSize", 6],
    ["catalogue", "pageSize", 96],
    ["behaviour", "staleAfterHours", 1],
    ["behaviour", "staleAfterHours", 36.5],
    ["behaviour", "staleAfterHours", 720],
    ["behaviour", "updateCheckMinutes", 5],
    ["behaviour", "updateCheckMinutes", 1440],
    ["catalogue", "categoryOrder", null],
    ["catalogue", "categoryOrder", []],
  ];
  for (const [section, key, value] of valid) {
    const result = loadConfigSections(setKey(base(), section, key, value));
    assert.equal(result.ok, true, `${section}.${key}=${String(value)}`);
    assert.deepEqual(warnPaths(result), [], `${section}.${key}=${String(value)}`);
    assert.deepEqual(result.sections[section][key], value);
  }
  const tooMany = loadConfigSections(
    setKey(base(), "catalogue", "categoryOrder", Array.from({ length: 201 }, (_, i) => `c${i}`)),
  );
  assert.equal(tooMany.sections.catalogue.categoryOrder, null);
  assert.ok(warnPaths(tooMany).includes("catalogue.categoryOrder"));
});

test("ui.businessName: valid kept, invalid ignored with warning, absent undefined", () => {
  assert.equal(
    loadConfigSections(setKey(base(), "ui", "businessName", "Kirana Store")).sections.ui.businessName,
    "Kirana Store",
  );
  for (const bad of ["", "a".repeat(81), 42]) {
    const result = loadConfigSections(setKey(base(), "ui", "businessName", bad));
    assert.equal(result.sections.ui.businessName, undefined);
    assert.ok(warnPaths(result).includes("ui.businessName"));
  }
  assert.equal(loadConfigSections(base()).sections.ui.businessName, undefined);
});

test("paths.imageOrigins: invalid entries dropped, duplicates removed, default empty", () => {
  const raw = base();
  raw.paths.imageOrigins = [
    "https://cdn.example.com",
    "http://insecure.example.com",
    "//evil.com",
    42,
    "https://CDN.example.com",
    "https://cdn.example.com",
    "https://images.example.com:8443",
  ];
  const result = loadConfigSections(raw);
  assert.deepEqual(result.sections.paths.imageOrigins, [
    "https://cdn.example.com",
    "https://images.example.com:8443",
  ]);
  assert.ok(warnPaths(result).includes("paths.imageOrigins"));

  const notArray = loadConfigSections(setKey(base(), "paths", "imageOrigins", "https://cdn.example.com"));
  assert.deepEqual(notArray.sections.paths.imageOrigins, []);
  assert.ok(warnPaths(notArray).includes("paths.imageOrigins"));
});

test("ui.theme sanitising: injection attempts and bad values dropped per key", () => {
  const raw = base();
  raw.ui = {
    theme: {
      primary: "red; background:url(x)",
      accent: "#fff",
      bg: "#12345",
      text: "#a1B2c3",
      muted: "10px",
      radius: "10em",
      gap: "12px",
      font: "Arial, sans-serif",
      evil: "#000000",
    },
  };
  const result = loadConfigSections(raw);
  assert.deepEqual(result.sections.ui.theme, {
    accent: "#fff",
    text: "#a1B2c3",
    gap: "12px",
    font: "Arial, sans-serif",
  });
  for (const path of ["ui.theme.primary", "ui.theme.bg", "ui.theme.muted", "ui.theme.radius", "ui.theme.evil"]) {
    assert.ok(warnPaths(result).includes(path), path);
  }

  const badFont = loadConfigSections(
    setKey(base(), "ui", "theme", { font: "x;behavior:url(evil)" }),
  );
  assert.deepEqual(badFont.sections.ui.theme, {});

  const notObject = loadConfigSections(setKey(base(), "ui", "theme", "ocean"));
  assert.deepEqual(notObject.sections.ui.theme, {});
  assert.ok(warnPaths(notObject).includes("ui.theme"));
});

test("non-object optional sections fall back to defaults with a warning", () => {
  const raw = base();
  raw.ui = "fancy";
  raw.search = 42;
  const result = loadConfigSections(raw);
  assert.equal(result.ok, true);
  assert.equal(result.sections.ui.locale, "en-IN");
  assert.equal(result.sections.search.debounceMs, 130);
  assert.ok(warnPaths(result).includes("ui"));
  assert.ok(warnPaths(result).includes("search"));
});

test("unknown keys are ignored with exactly one warning", () => {
  const raw = base();
  raw.extraTop = 1;
  raw.ui = { nope: 2 };
  raw.paths.extraPath = 3;
  const result = loadConfigSections(raw);
  assert.equal(result.ok, true);
  const unknownIssues = result.issues.filter((issue) => issue.path === "$");
  assert.equal(unknownIssues.length, 1);
  assert.match(unknownIssues[0].message, /unknown keys ignored/);
});

test("sections are isolated and freshly copied (AD-27)", () => {
  const raw = base();
  raw.paths.imageOrigins = ["https://cdn.example.com"];
  raw.catalogue = { categoryOrder: ["snacks"] };
  raw.ui = { theme: { primary: "#111111" } };
  const snapshot = clone(raw);
  const result = loadConfigSections(raw);
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.sections).sort(), [
    "behaviour",
    "catalogue",
    "features",
    "paths",
    "search",
    "ui",
  ]);
  assert.deepEqual(Object.keys(result.sections.paths).sort(), ["data", "imageOrigins"]);
  // Mutating the result must not mutate the frozen defaults or the input.
  result.sections.paths.imageOrigins.push("https://other.example.com");
  result.sections.ui.theme.primary = "#222222";
  result.sections.catalogue.categoryOrder.push("drinks");
  assert.deepEqual([...CONFIG_DEFAULTS.paths.imageOrigins], []);
  assert.deepEqual(raw, snapshot);
  assert.notEqual(result.sections.catalogue.categoryOrder, raw.catalogue.categoryOrder);
});
