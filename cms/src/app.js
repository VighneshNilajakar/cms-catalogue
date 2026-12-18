// Instance lifecycle and orchestration (Architecture.md 2.3, 5.2, 5.10,
// 7.1, 7.7). Owns one instance: the nine gated loading stages, the atomic
// snapshot swap, events, refresh() and destroy(). UI rendering beyond the
// loading/freshness/error shells lives in ui/* (step 4.4 replaces the list
// rendering here); URL/history wiring is step 4.6 (this module touches no
// URL and no History API yet).

import { ERROR_CODES, SCHEMA_VERSIONS_SUPPORTED } from "./core/contract.js";
import { loadConfigSections } from "./core/config.js";
import { createLoader } from "./core/loader.js";
import {
  guardCatalogue,
  guardManifest,
  guardStock,
  guardTaxonomy,
} from "./core/guards.js";
import { buildDataset } from "./core/dataset.js";
import { buildIndex } from "./core/search.js";
import { getFreshness, parseTimestamp, formatTimestamp } from "./core/freshness.js";
import { validateImagesBase } from "./core/images.js";
import { BUILTIN_FALLBACK, createStrings } from "./core/i18n.js";

const FRESHNESS_RECHECK_MS = 15 * 60 * 1000;
const LOADING_SLOW_MS = 5000;

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function doc() {
  return globalThis.document;
}

function makeEl(tag, className, text) {
  const element = doc().createElement(tag);
  if (className) element.setAttribute("class", className);
  if (text !== undefined && text !== null) element.textContent = String(text);
  return element;
}

function clearChildren(node) {
  while (node && node.firstChild) node.removeChild(node.firstChild);
}

function dispatch(container, name, detail) {
  try {
    container.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
  } catch {
    // Events never break the pipeline.
  }
}

// Aggregated diagnostics (7.8): one console.warn per (code, where) group.
function logDiagnostics(issues) {
  try {
    const groups = new Map();
    for (const item of Array.isArray(issues) ? issues : []) {
      const key = `${item.code ?? item.guard ?? "issue"}|${item.where ?? item.path ?? ""}|${item.message ?? ""}`;
      const group = groups.get(key) ?? { key, count: 0, samples: [] };
      group.count += 1;
      const id = item.id ?? item.where;
      if (typeof id === "string" && group.samples.length < 3) group.samples.push(id);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      console.warn(`cms diagnostic ${group.key} x${group.count}`);
    }
  } catch {
    // Diagnostics never break loading.
  }
}

const ERROR_MESSAGE_KEY = {
  E_BROWSER_UNSUPPORTED: "errorBrowser",
  E_MULTIPLE_INSTANCES: "errorMultiple",
  E_CONFIG_FETCH: "errorLoad",
  E_MANIFEST_FETCH: "errorLoad",
  E_TAXONOMY_FETCH: "errorLoad",
  E_CATALOG_FETCH: "errorLoad",
  E_STOCK_FETCH: "errorLoad",
  E_CONFIG_INVALID: "errorGeneric",
  E_MANIFEST_INVALID: "errorGeneric",
  E_TAXONOMY_INVALID: "errorGeneric",
  E_CATALOG_INVALID: "errorGeneric",
  E_STOCK_INVALID: "errorGeneric",
  E_INDEX: "errorGeneric",
  E_RENDER: "errorRender",
  E_SCHEMA_UNSUPPORTED: "errorSchema",
};

// Exact section 13 messages, used when the loaded strings do not hold the key.
const ERROR_LITERAL = {
  E_BROWSER_UNSUPPORTED: "This catalogue needs a newer browser.",
  E_MULTIPLE_INSTANCES: "This catalogue is already shown on this page.",
  E_CONFIG_FETCH: "The catalogue could not be loaded. Please check your connection and try again.",
  E_MANIFEST_FETCH: "The catalogue could not be loaded. Please check your connection and try again.",
  E_TAXONOMY_FETCH: "The catalogue could not be loaded. Please check your connection and try again.",
  E_CATALOG_FETCH: "The catalogue could not be loaded. Please check your connection and try again.",
  E_STOCK_FETCH: "The catalogue could not be loaded. Please check your connection and try again.",
  E_CONFIG_INVALID: "The catalogue could not be loaded.",
  E_MANIFEST_INVALID: "The catalogue could not be loaded.",
  E_TAXONOMY_INVALID: "The catalogue could not be loaded.",
  E_CATALOG_INVALID: "The catalogue could not be loaded.",
  E_STOCK_INVALID: "The catalogue could not be loaded.",
  E_INDEX: "The catalogue could not be loaded.",
  E_RENDER: "Something went wrong while showing the catalogue.",
  E_SCHEMA_UNSUPPORTED: "This catalogue needs an updated version of the page.",
};

const RETRYABLE = new Set([
  "E_CONFIG_FETCH",
  "E_MANIFEST_FETCH",
  "E_TAXONOMY_FETCH",
  "E_CATALOG_FETCH",
  "E_STOCK_FETCH",
  "E_MANIFEST_INVALID",
  "E_TAXONOMY_INVALID",
  "E_CATALOG_INVALID",
  "E_STOCK_INVALID",
  "E_INDEX",
  "E_RENDER",
]);

const FILE_KINDS = [
  ["taxonomy", "E_TAXONOMY_FETCH", "E_TAXONOMY_INVALID", "taxonomy"],
  ["catalog", "E_CATALOG_FETCH", "E_CATALOG_INVALID", "catalogue"],
  ["stock", "E_STOCK_FETCH", "E_STOCK_INVALID", "stock"],
];

// A fatal panel for the entry module (feature check, multiple instances):
// moves the container's fallback children aside and shows the message.
// Returns a restore function. Used by cms.js before an instance exists.
export function showFatalPanel(container, code, message) {
  const documentRef = doc();
  const fragment = documentRef.createDocumentFragment();
  while (container.firstChild) fragment.appendChild(container.firstChild);
  clearChildren(container);
  const panel = makeEl("div", "cms-error");
  panel.setAttribute("role", "alert");
  panel.appendChild(makeEl("p", "cms-error__message", message));
  container.appendChild(panel);
  dispatch(container, "cms:error", {
    code,
    severity: "fatal",
    phase: code === ERROR_CODES.MULTIPLE_INSTANCES ? "mount" : "feature check",
    message,
    recoverable: false,
  });
  let restored = false;
  return function restoreFallback() {
    if (restored) return;
    restored = true;
    clearChildren(container);
    while (fragment.firstChild) container.appendChild(fragment.firstChild);
  };
}

export function builtinMessage(key) {
  return createStrings({}, BUILTIN_FALLBACK)(key);
}

function categoryTextFor(dataset, product) {
  const own = dataset.categoryName(product.categoryId);
  const parent = product.parentId ? dataset.categoryName(product.parentId) : "";
  return [own, parent].filter((part) => part !== "").join(" ");
}

export function createInstance(container, deps) {
  const options = isObject(deps) ? deps : {};
  const documentRef = doc();
  const nowFn = typeof options.nowFn === "function" ? options.nowFn : () => Date.now();
  const fetchFn =
    typeof options.fetchFn === "function"
      ? options.fetchFn
      : (url, fetchOptions) => globalThis.fetch(url, fetchOptions);
  const pageOrigin =
    typeof options.pageOrigin === "string"
      ? options.pageOrigin
      : typeof globalThis.location?.origin === "string"
        ? globalThis.location.origin
        : "";

  const instance = {
    status: "mounting",
    options: { configUrl: options.configUrl, stringsUrl: options.stringsUrl },
    sections: null,
    strings: createStrings({}, BUILTIN_FALLBACK),
    snapshot: null,
    ui: { pages: 1 },
    version: typeof options.version === "string" ? options.version : "",
    destroyed: false,
  };

  const ctl = {
    controller: new AbortController(),
    listeners: [],
    timers: [],
    lastCheckMs: 0,
    refreshing: null,
    initial: null,
    els: {},
    appliedThemeKeys: [],
  };

  const fallbackFragment = documentRef.createDocumentFragment();
  while (container.firstChild) fallbackFragment.appendChild(container.firstChild);
  clearChildren(container);

  const appRoot = makeEl("div", "cms-app");
  container.appendChild(appRoot);
  ctl.els.root = appRoot;

  function on(target, type, handler) {
    try {
      target.addEventListener(type, handler);
      ctl.listeners.push({ target, type, handler });
    } catch {
      // Listener registration is best-effort at this stage.
    }
  }

  function emitError(code, severity, phase, cause, file) {
    const detail = {
      code,
      severity,
      phase,
      message: cause && typeof cause.message === "string" ? cause.message : code,
      recoverable: severity === "degraded" ? true : RETRYABLE.has(code),
    };
    if (cause && typeof cause.code === "string" && cause.code !== code) detail.cause = cause.code;
    if (file) detail.file = file;
    dispatch(container, "cms:error", detail);
  }

  function renderLoading() {
    clearChildren(appRoot);
    const loading = makeEl("div", "cms-loading", instance.strings("loading"));
    loading.setAttribute("role", "status");
    const slow = makeEl("p", "cms-loading__slow", instance.strings("loadingSlow"));
    slow.setAttribute("hidden", "");
    loading.appendChild(slow);
    appRoot.appendChild(loading);
    ctl.els.loading = loading;
    ctl.els.loadingSlow = slow;
    const timer = setTimeout(() => {
      if (!instance.destroyed && instance.status === "mounting" && slow) {
        try {
          slow.removeAttribute("hidden");
        } catch {
          // Ignored.
        }
      }
    }, LOADING_SLOW_MS);
    ctl.timers.push(timer);
  }

  function renderErrorPanel(code) {
    clearChildren(appRoot);
    const panel = makeEl("div", "cms-error");
    panel.setAttribute("role", "alert");
    const messageKey = ERROR_MESSAGE_KEY[code] ?? "errorGeneric";
    const localized = instance.strings(messageKey);
    // With only BUILTIN_FALLBACK loaded, non-subset keys resolve to the key
    // itself (5.4); the panel then uses the exact section 13 wording.
    const message = localized !== messageKey ? localized : ERROR_LITERAL[code] ?? localized;
    panel.appendChild(makeEl("p", "cms-error__message", message));
    if (RETRYABLE.has(code)) {
      const button = makeEl("button", "cms-error__retry", instance.strings("tryAgain"));
      button.setAttribute("type", "button");
      on(button, "click", () => {
        void handle.refresh();
      });
      panel.appendChild(button);
    }
    appRoot.appendChild(panel);
    ctl.els = { root: appRoot };
  }

  function freshnessText() {
    const freshness = instance.snapshot ? instance.snapshot.freshness : null;
    if (!freshness) return { banner: null, line: instance.strings("lastUpdatedUnknown") };
    const stamp =
      typeof freshness.lastSyncMs === "number" && freshness.lastSyncMs !== null
        ? formatTimestamp(
            freshness.lastSyncMs,
            instance.sections.ui.locale,
            instance.sections.ui.timezone,
          )
        : "";
    const line =
      stamp !== ""
        ? instance.strings("lastUpdated", { timestamp: stamp })
        : instance.strings("lastUpdatedUnknown");
    const banner =
      freshness.state === "stale" || freshness.state === "missing" || freshness.state === "invalid"
        ? instance.strings("staleBanner")
        : null;
    return { banner, line };
  }

  function renderFreshnessInto(el) {
    clearChildren(el);
    const { banner, line } = freshnessText();
    if (banner !== null) {
      el.appendChild(makeEl("p", "cms-freshness__banner", banner));
    }
    el.appendChild(makeEl("p", "cms-freshness__line", line));
  }

  function renderReady() {
    clearChildren(appRoot);
    const freshnessEl = makeEl("div", "cms-freshness");
    freshnessEl.setAttribute("role", "status");
    renderFreshnessInto(freshnessEl);

    const updateBar = makeEl("div", "cms-update-bar");
    updateBar.setAttribute("hidden", "");
    updateBar.appendChild(makeEl("span", "cms-update-bar__text", instance.strings("updateAvailable")));
    const refreshButton = makeEl("button", "cms-update-bar__button", instance.strings("refresh"));
    refreshButton.setAttribute("type", "button");
    on(refreshButton, "click", () => {
      void handle.refresh();
    });
    updateBar.appendChild(refreshButton);

    const notice = makeEl("div", "cms-notice");
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-live", "polite");
    notice.setAttribute("hidden", "");
    notice.appendChild(makeEl("p", "cms-notice__text", instance.strings("refreshFailed")));

    const list = makeEl("ul", "cms-grid");
    const snapshot = instance.snapshot;
    const pageSize = instance.sections.catalogue.pageSize;
    const visible = snapshot.dataset.eligible.slice(0, pageSize * instance.ui.pages);
    for (const product of visible) {
      const item = makeEl("li", "cms-card");
      item.appendChild(makeEl("span", "cms-card__name", product.nameText));
      list.appendChild(item);
    }

    appRoot.appendChild(freshnessEl);
    appRoot.appendChild(updateBar);
    appRoot.appendChild(notice);
    appRoot.appendChild(list);
    ctl.els = { root: appRoot, freshness: freshnessEl, updateBar, notice, list };
  }

  function applyTheme() {
    try {
      const theme = instance.sections && instance.sections.ui ? instance.sections.ui.theme : {};
      const mapping = {
        primary: "--cms-primary",
        accent: "--cms-accent",
        bg: "--cms-bg",
        surface: "--cms-surface",
        text: "--cms-text",
        muted: "--cms-muted",
        border: "--cms-border",
        radius: "--cms-radius",
        gap: "--cms-gap",
        font: "--cms-font",
      };
      for (const key of Object.keys(theme)) {
        const property = mapping[key];
        if (!property) continue;
        container.style.setProperty(property, theme[key]);
        ctl.appliedThemeKeys.push(property);
      }
    } catch {
      // Theme application is cosmetic only.
    }
  }

  function fatal(code, phase, cause, file) {
    instance.status = "error";
    emitError(code, "fatal", phase, cause, file);
    try {
      renderErrorPanel(code);
    } catch {
      // A render failure must not escape; the event already fired.
      try {
        const messageEl = makeEl("p", "cms-error__message", instance.strings("errorRender"));
        clearChildren(appRoot);
        appRoot.appendChild(messageEl);
      } catch {
        // Nothing more can be shown.
      }
    }
    return { ok: false, error: { code, cause: cause && cause.code ? cause.code : undefined } };
  }

  function loaderFor(pathsSection) {
    return createLoader({
      fetchFn,
      signal: ctl.controller.signal,
      paths: pathsSection ?? {},
      sleepFn: options.sleepFn,
      timeoutMs: options.timeoutMs,
      retryDelayMs: options.retryDelayMs,
    });
  }

  function validatedImages(manifestValue) {
    try {
      if (!isObject(manifestValue) || !isObject(manifestValue.images)) return null;
      const base = validateImagesBase(
        manifestValue.images.base,
        instance.sections.paths.imageOrigins,
        pageOrigin,
      );
      if (base === null) return null;
      return { base, ext: "webp", widths: [...manifestValue.images.widths] };
    } catch {
      return null;
    }
  }

  async function buildSnapshotFromManifest(manifestValue, loader) {
    const loaded = await loader.loadDataFiles(manifestValue);
    if (!loaded.ok) {
      const kind = FILE_KINDS.find(([name]) => name === loaded.error.file) ?? FILE_KINDS[1];
      const code = loaded.error.code === "PARSE" ? kind[2] : kind[1];
      return { ok: false, code, cause: loaded.error };
    }
    const docs = loaded.value;
    const taxonomyGuard = guardTaxonomy(docs.taxonomy);
    if (taxonomyGuard.value === null) {
      logDiagnostics(taxonomyGuard.issues);
      return { ok: false, code: "E_TAXONOMY_INVALID", cause: { code: "E_TAXONOMY_INVALID" } };
    }
    const catalogGuard = guardCatalogue(docs.catalog);
    if (catalogGuard === null) {
      return { ok: false, code: "E_CATALOG_INVALID", cause: { code: "E_CATALOG_INVALID" } };
    }
    const stockGuard = guardStock(docs.stock);
    if (stockGuard === null) {
      return { ok: false, code: "E_STOCK_INVALID", cause: { code: "E_STOCK_INVALID" } };
    }
    logDiagnostics([
      ...taxonomyGuard.issues,
      ...catalogGuard.issues,
      ...stockGuard.issues,
    ]);
    const dataset = buildDataset({
      manifest: docs.manifest,
      taxonomy: taxonomyGuard.value,
      products: catalogGuard.products,
      stockItems: stockGuard.items,
      lang: instance.sections.ui.defaultLang,
      defaultLang: instance.sections.ui.defaultLang,
    });
    logDiagnostics(dataset.diagnostics);
    const indexed = dataset.eligible.map((product) => ({
      ...product,
      categoryText: categoryTextFor(dataset, product),
    }));
    let index;
    try {
      index = await buildIndex(indexed, {
        locale: instance.sections.ui.locale,
        signal: ctl.controller.signal,
      });
    } catch (error) {
      return {
        ok: false,
        code: "E_INDEX",
        cause: { code: "E_INDEX", message: error && error.message ? error.message : "index failed" },
      };
    }
    const manifestFinal = docs.manifest;
    return {
      ok: true,
      snapshot: {
        manifest: manifestFinal,
        taxonomy: taxonomyGuard.value,
        dataset,
        index,
        freshness: getFreshness(
          manifestFinal.lastSyncAt,
          nowFn(),
          instance.sections.behaviour.staleAfterHours,
        ),
        images: validatedImages(manifestFinal),
      },
    };
  }

  async function loadManifestGuarded(loader) {
    const fetched = await loader.loadManifest();
    if (!fetched.ok) {
      const code = fetched.error.code === "PARSE" ? "E_MANIFEST_INVALID" : "E_MANIFEST_FETCH";
      return { ok: false, code, cause: fetched.error };
    }
    const rawVersion = isObject(fetched.value) ? fetched.value.schemaVersion : undefined;
    if (!SCHEMA_VERSIONS_SUPPORTED.includes(rawVersion)) {
      // Distinguish unsupported (stage 4) from merely malformed (G-02) only
      // when a schemaVersion is present at all.
      if (Number.isInteger(rawVersion)) {
        return {
          ok: false,
          code: "E_SCHEMA_UNSUPPORTED",
          cause: { code: "E_SCHEMA_UNSUPPORTED" },
          file: "manifest",
        };
      }
    }
    const guarded = guardManifest(fetched.value);
    if (guarded.value === null) {
      logDiagnostics(guarded.issues);
      return { ok: false, code: "E_MANIFEST_INVALID", cause: { code: "E_MANIFEST_INVALID" } };
    }
    logDiagnostics(guarded.issues);
    return { ok: true, manifest: guarded.value };
  }

  function readyDetail(reason) {
    const snapshot = instance.snapshot;
    return {
      reason,
      version: instance.version,
      datasetVersion: snapshot.manifest.datasetVersion,
      businessId:
        isObject(snapshot.manifest.business) && typeof snapshot.manifest.business.id === "string"
          ? snapshot.manifest.business.id
          : null,
      eligibleCount: snapshot.dataset.eligible.length,
      catalogueCount: snapshot.dataset.counts.catalogue,
      freshness: {
        state: snapshot.freshness.state,
        ageHours: snapshot.freshness.ageHours,
      },
    };
  }

  async function runInitialPipeline() {
    instance.status = "mounting";
    renderLoading();
    const firstLoader = loaderFor(null);
    const [configResult, stringsResult] = await Promise.all([
      firstLoader.loadConfig(instance.options.configUrl),
      firstLoader.loadStrings(instance.options.stringsUrl),
    ]);
    if (instance.destroyed) return { ok: false, error: { code: "ABORT" } };

    if (stringsResult.ok && isObject(stringsResult.value)) {
      instance.strings = createStrings(stringsResult.value, BUILTIN_FALLBACK);
    } else {
      instance.strings = createStrings({}, BUILTIN_FALLBACK);
      emitError("E_STRINGS_FETCH", "degraded", "i18n", {
        code: "E_STRINGS_FETCH",
        message: stringsResult.ok ? "strings are not an object" : stringsResult.error.message,
      });
    }

    if (!configResult.ok) {
      const code =
        configResult.error.code === "PARSE" ? "E_CONFIG_INVALID" : "E_CONFIG_FETCH";
      return fatal(code, "config", configResult.error);
    }
    const loaded = loadConfigSections(configResult.value);
    if (!loaded.ok) {
      const file = loaded.error.code === "E_SCHEMA_UNSUPPORTED" ? "config" : undefined;
      return fatal(loaded.error.code, "config", loaded.error, file);
    }
    instance.sections = loaded.sections;
    logDiagnostics(
      loaded.issues.map((issue) => ({ code: "config", where: issue.path, message: issue.message })),
    );
    applyTheme();

    const loader = loaderFor(instance.sections.paths);
    const manifestStage = await loadManifestGuarded(loader);
    if (!manifestStage.ok) {
      return fatal(manifestStage.code, "manifest", manifestStage.cause, manifestStage.file);
    }
    const built = await buildSnapshotFromManifest(manifestStage.manifest, loader);
    if (!built.ok) {
      const phase =
        built.code.startsWith("E_TAXONOMY") || built.code === "E_TAXONOMY_INVALID"
          ? "taxonomy"
          : built.code.startsWith("E_CATALOG")
            ? "catalogue"
            : built.code.startsWith("E_STOCK")
              ? "stock"
              : "search index";
      return fatal(built.code, phase, built.cause);
    }
    if (instance.destroyed) return { ok: false, error: { code: "ABORT" } };
    instance.snapshot = built.snapshot;
    instance.status = "ready";
    instance.ui.pages = 1;
    ctl.lastCheckMs = nowFn();
    try {
      renderReady();
    } catch (error) {
      return fatal("E_RENDER", "render", {
        code: "E_RENDER",
        message: error && error.message ? error.message : "render failed",
      });
    }
    dispatch(container, "cms:ready", readyDetail("mount"));
    return { ok: true };
  }

  async function runRefreshPipeline() {
    instance.status = "refreshing";
    const loader = loaderFor(instance.sections.paths);
    const manifestStage = await loadManifestGuarded(loader);
    if (!manifestStage.ok) return { ok: false, code: manifestStage.code, cause: manifestStage.cause };
    const current = instance.snapshot;
    if (manifestStage.manifest.datasetVersion === current.manifest.datasetVersion) {
      // Manifest-only (or no-op) refresh: share dataset and index (7.7, 9.8).
      const next = {
        ...current,
        manifest: manifestStage.manifest,
        images: validatedImages(manifestStage.manifest) ?? current.images,
        freshness: getFreshness(
          manifestStage.manifest.lastSyncAt,
          nowFn(),
          instance.sections.behaviour.staleAfterHours,
        ),
      };
      instance.snapshot = next;
      instance.status = "ready";
      ctl.lastCheckMs = nowFn();
      if (ctl.els.freshness) {
        try {
          renderFreshnessInto(ctl.els.freshness);
        } catch {
          // Fall through to a full render below if partial update fails.
          renderReady();
        }
      } else {
        renderReady();
      }
      dispatch(container, "cms:ready", readyDetail("refresh"));
      return { ok: true };
    }
    const built = await buildSnapshotFromManifest(manifestStage.manifest, loader);
    if (!built.ok) return { ok: false, code: built.code, cause: built.cause };
    if (instance.destroyed) return { ok: false, code: "ABORT", cause: { code: "ABORT" } };
    instance.snapshot = built.snapshot;
    instance.status = "ready";
    instance.ui.pages = 1;
    ctl.lastCheckMs = nowFn();
    try {
      renderReady();
    } catch (error) {
      return {
        ok: false,
        code: "E_RENDER",
        cause: { code: "E_RENDER", message: error && error.message ? error.message : "render failed" },
      };
    }
    dispatch(container, "cms:ready", readyDetail("refresh"));
    return { ok: true };
  }

  async function checkForUpdates() {
    if (instance.destroyed || !instance.snapshot || instance.status !== "ready") return;
    if (ctl.refreshing) return;
    const now = nowFn();
    const intervalMs = instance.sections.behaviour.updateCheckMinutes * 60000;
    if (ctl.lastCheckMs !== 0 && now - ctl.lastCheckMs < intervalMs) return;
    ctl.lastCheckMs = now;
    const loader = loaderFor(instance.sections.paths);
    const manifestStage = await loadManifestGuarded(loader);
    if (!manifestStage.ok || instance.destroyed || !instance.snapshot) return;
    const current = instance.snapshot;
    const nextManifest = manifestStage.manifest;
    if (nextManifest.datasetVersion === current.manifest.datasetVersion) {
      const oldMs = parseTimestamp(current.manifest.lastSyncAt);
      const newMs = parseTimestamp(nextManifest.lastSyncAt);
      if (newMs !== null && oldMs !== null && newMs > oldMs) {
        instance.snapshot = {
          ...current,
          manifest: nextManifest,
          images: validatedImages(nextManifest) ?? current.images,
          freshness: getFreshness(
            nextManifest.lastSyncAt,
            nowFn(),
            instance.sections.behaviour.staleAfterHours,
          ),
        };
        if (ctl.els.freshness) {
          try {
            renderFreshnessInto(ctl.els.freshness);
          } catch {
            // Freshness display is best-effort here; the next render fixes it.
          }
        }
      }
      return;
    }
    if (ctl.els.updateBar) {
      try {
        ctl.els.updateBar.removeAttribute("hidden");
      } catch {
        // Best-effort.
      }
    }
  }

  function onVisibilityChange() {
    try {
      if (documentRef.visibilityState === "visible") void checkForUpdates();
    } catch {
      // Ignored.
    }
  }

  function onFreshnessTimer() {
    if (
      instance.destroyed ||
      !instance.snapshot ||
      instance.status !== "ready" ||
      !ctl.els.freshness
    ) {
      return;
    }
    instance.snapshot = {
      ...instance.snapshot,
      freshness: getFreshness(
        instance.snapshot.manifest.lastSyncAt,
        nowFn(),
        instance.sections.behaviour.staleAfterHours,
      ),
    };
    try {
      renderFreshnessInto(ctl.els.freshness);
    } catch {
      // Ignored.
    }
  }

  const handle = {
    version: instance.version,
    refresh() {
      return refreshImpl();
    },
    destroy() {
      destroyImpl();
    },
  };

  async function refreshImpl() {
    if (instance.destroyed) return false;
    if (ctl.refreshing) return ctl.refreshing;
    if (instance.status === "mounting") {
      if (ctl.initial) {
        const initialResult = await ctl.initial;
        return Boolean(initialResult && initialResult.ok && !instance.destroyed);
      }
      return false;
    }
    const run = (async () => {
      try {
        if (instance.status === "error" || !instance.snapshot) {
          const result = await runInitialPipeline().catch((error) => ({
            ok: false,
            error: { code: "E_RENDER", message: error && error.message ? error.message : "failed" },
          }));
          return Boolean(result && result.ok);
        }
        const result = await runRefreshPipeline();
        if (instance.destroyed) return false;
        if (result.ok) {
          if (ctl.els.notice) {
            try {
              ctl.els.notice.setAttribute("hidden", "");
            } catch {
              // Ignored.
            }
          }
          return true;
        }
        instance.status = "ready";
        emitError("E_REFRESH_FAILED", "degraded", "refresh", {
          code: result.code ?? "E_REFRESH_FAILED",
          message: result.cause && result.cause.message ? result.cause.message : "refresh failed",
        });
        if (ctl.els.notice) {
          try {
            ctl.els.notice.removeAttribute("hidden");
          } catch {
            // Ignored.
          }
        }
        return false;
      } catch {
        if (instance.snapshot && !instance.destroyed) instance.status = "ready";
        return false;
      } finally {
        ctl.refreshing = null;
      }
    })();
    ctl.refreshing = run;
    return run;
  }

  function destroyImpl() {
    if (instance.destroyed) return;
    instance.destroyed = true;
    instance.status = "destroyed";
    try {
      ctl.controller.abort();
    } catch {
      // Ignored.
    }
    for (const timer of ctl.timers) {
      try {
        clearTimeout(timer);
        clearInterval(timer);
      } catch {
        // Ignored.
      }
    }
    ctl.timers = [];
    for (const { target, type, handler } of ctl.listeners) {
      try {
        target.removeEventListener(type, handler);
      } catch {
        // Ignored.
      }
    }
    ctl.listeners = [];
    for (const property of ctl.appliedThemeKeys) {
      try {
        container.style.removeProperty(property);
      } catch {
        // Ignored.
      }
    }
    ctl.appliedThemeKeys = [];
    clearChildren(container);
    while (fallbackFragment.firstChild) container.appendChild(fallbackFragment.firstChild);
    if (typeof options.onDestroy === "function") {
      try {
        options.onDestroy();
      } catch {
        // Ignored.
      }
    }
  }

  on(documentRef, "visibilitychange", onVisibilityChange);
  const freshnessTimer = setInterval(onFreshnessTimer, FRESHNESS_RECHECK_MS);
  ctl.timers.push(freshnessTimer);

  ctl.initial = (async () => {
    try {
      return await runInitialPipeline();
    } catch (error) {
      if (!instance.destroyed) {
        return fatal("E_RENDER", "render", {
          code: "E_RENDER",
          message: error && error.message ? error.message : "failed",
        });
      }
      return { ok: false, error: { code: "ABORT" } };
    }
  })();

  return { handle, done: ctl.initial, instance };
}
