// Instance lifecycle and orchestration (Architecture.md 2.3, 5.2, 5.10,
// 7.1, 7.7). Owns one instance: the nine gated loading stages, the atomic
// snapshot swap, events, refresh() and destroy(). Rendering is delegated
// to ui/*; the dialog (step 4.5) and URL/history wiring (step 4.6) plug
// into openProduct/applyUiState below.

import {
  OTHER_CATEGORY_ID,
  SCHEMA_VERSIONS_SUPPORTED,
} from "./core/contract.js";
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
import { runQuery } from "./core/query.js";
import { buildUrl, historyAction, parseUrlState } from "./core/state.js";
import { getFreshness, parseTimestamp } from "./core/freshness.js";
import { validateImagesBase } from "./core/images.js";
import { BUILTIN_FALLBACK, createStrings } from "./core/i18n.js";
import { createLoading, createNotice, createUpdateBar, renderFreshness } from "./ui/banner.js";
import { RETRYABLE_CODES, renderErrorPanel } from "./ui/errors.js";
import { createShell } from "./ui/shell.js";
import { createControls, toggleAvailability } from "./ui/controls.js";
import { createCards, createShowMore } from "./ui/cards.js";
import { createDialog } from "./ui/dialog.js";
import { clearChildren, el, listen, setHidden } from "./ui/dom.js";

export { showFatalPanel } from "./ui/errors.js";

const FRESHNESS_RECHECK_MS = 15 * 60 * 1000;
const LOADING_SLOW_MS = 5000;

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function dispatch(container, name, detail) {
  try {
    container.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
  } catch {
    // Events never break the pipeline.
  }
}

// Aggregated diagnostics (7.8): one console.warn per (code, location) group with a count and
// up to 3 sample ids. Record-level locations (ids, array indices) never create separate groups,
// so 10,000 products cannot produce 10,000 lines.
const DIAGNOSTIC_SAMPLES = 3;

export function aggregateDiagnostics(issues) {
  const groups = new Map();
  for (const item of Array.isArray(issues) ? issues : []) {
    const code = String(item.code ?? item.guard ?? "issue");
    const isRecordLevel = item.code !== undefined && item.guard === undefined;
    const location = isRecordLevel ? "" : String(item.path ?? item.where ?? "").replace(/\[\d+\]/g, "[]");
    const key = `${code}${location === "" ? "" : `|${location}`}`;
    const group = groups.get(key) ?? { key, count: 0, samples: [] };
    group.count += 1;
    const sample = String(item.where ?? item.path ?? "");
    if (sample !== "" && group.samples.length < DIAGNOSTIC_SAMPLES && !group.samples.includes(sample)) {
      group.samples.push(sample);
    }
    groups.set(key, group);
  }
  return [...groups.values()];
}

function logDiagnostics(issues) {
  try {
    for (const group of aggregateDiagnostics(issues)) {
      const sample = group.samples.length > 0 ? ` e.g. ${group.samples.join(", ")}` : "";
      console.warn(`cms diagnostic ${group.key} x${group.count}${sample}`);
    }
  } catch {
    // Diagnostics never break loading.
  }
}

const FILE_KINDS = [
  ["taxonomy", "E_TAXONOMY_FETCH", "E_TAXONOMY_INVALID", "taxonomy"],
  ["catalog", "E_CATALOG_FETCH", "E_CATALOG_INVALID", "catalogue"],
  ["stock", "E_STOCK_FETCH", "E_STOCK_INVALID", "stock"],
];

function categoryTextFor(dataset, product) {
  const own = dataset.categoryName(product.categoryId);
  const parent = product.parentId ? dataset.categoryName(product.parentId) : "";
  return [own, parent].filter((part) => part !== "").join(" ");
}

export function createInstance(container, deps) {
  const options = isObject(deps) ? deps : {};
  const documentRef = globalThis.document;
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
    ui: { q: "", cat: null, av: null, sort: null, product: null, pages: 1 },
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
    view: null,
    appliedThemeKeys: [],
    lastResult: null,
    suppressHistory: false,
  };

  // Performance marks (14.3): exactly the six names of 14.3, each at most
  // once per instance, and only on the initial-load path below. Marking is
  // best-effort measurement; it must never break loading.
  const emittedMarks = new Set();
  function markPerf(name) {
    if (emittedMarks.has(name)) return;
    emittedMarks.add(name);
    try {
      globalThis.performance?.mark?.(name);
    } catch {
      // Ignored: measurement never breaks loading.
    }
  }
  markPerf("cms:mount-start");

  const fallbackFragment = documentRef.createDocumentFragment();
  while (container.firstChild) fallbackFragment.appendChild(container.firstChild);
  clearChildren(container);

  const appRoot = el("div", "cms-app");
  container.appendChild(appRoot);

  function on(target, type, handler) {
    try {
      listen(ctl.listeners, target, type, handler);
    } catch {
      // Listener registration is best-effort.
    }
  }

  function emitError(code, severity, phase, cause, file) {
    const detail = {
      code,
      severity,
      phase,
      message: cause && typeof cause.message === "string" ? cause.message : code,
      recoverable: severity === "degraded" ? true : RETRYABLE_CODES.has(code),
    };
    if (cause && typeof cause.code === "string" && cause.code !== code) detail.cause = cause.code;
    if (file) detail.file = file;
    dispatch(container, "cms:error", detail);
  }

  // ---- dialog (ui/dialog.js) ----
  function openProduct(product, triggerEl) {
    if (!product || instance.destroyed || !instance.snapshot) return false;
    const view = ensureShell();
    if (!view.dialog) return false;
    const prev = { ...instance.ui };
    if (instance.ui.product === product.id && view.dialog.isOpen()) return true;
    instance.ui.product = product.id;
    if (!ctl.suppressHistory) {
      syncUrl(instance.ui, historyAction(prev, instance.ui));
    }
    return view.dialog.open(product, triggerEl);
  }

  function createDialogForView(shell) {
    return createDialog({
      t: instance.strings,
      listeners: ctl.listeners,
      uiSection: instance.sections.ui,
      lockPageScroll: instance.sections.behaviour.lockPageScroll,
      host: shell.dialogHost,
      getView: () => {
        const snapshot = instance.snapshot;
        if (!snapshot) return {};
        return {
          imagesCfg: snapshot.images,
          currency: snapshot.manifest.currency,
          locale: instance.sections.ui.locale,
          timezone: instance.sections.ui.timezone,
          freshness: snapshot.freshness,
          declaredKeys: new Set(snapshot.taxonomy.attributeDefs.map((def) => def.key)),
        };
      },
      getFallbackFocus: () => (ctl.view && ctl.view.shell ? ctl.view.shell.summary : null),
      onClose: () => {
        if (instance.ui.product === null) return;
        const prev = { ...instance.ui };
        instance.ui.product = null;
        if (!ctl.suppressHistory) {
          syncUrl(instance.ui, historyAction(prev, instance.ui));
        }
      },
    });
  }

  function locationParts() {
    const loc = globalThis.location ?? {};
    return {
      pathname: typeof loc.pathname === "string" ? loc.pathname : "/",
      search: typeof loc.search === "string" ? loc.search : "",
      hash: typeof loc.hash === "string" ? loc.hash : "",
    };
  }

  function hrefFor(productId) {
    return buildUrl(locationParts(), { ...instance.ui, product: productId });
  }

  function historyObj() {
    try {
      return globalThis.history ?? null;
    } catch {
      return null;
    }
  }

  function readHistoryState() {
    try {
      const h = historyObj();
      return h ? h.state : null;
    } catch {
      return null;
    }
  }

  function currentUrlString() {
    const p = locationParts();
    return `${p.pathname}${p.search}${p.hash}`;
  }

  function removeProductParamFromUrl() {
    const p = locationParts();
    const raw = p.search.startsWith("?") ? p.search.slice(1) : p.search;
    if (raw === "") return null;
    const kept = [];
    let removed = false;
    for (const segment of raw.split("&")) {
      if (segment === "") continue;
      const eq = segment.indexOf("=");
      const nameRaw = eq === -1 ? segment : segment.slice(0, eq);
      let name = nameRaw;
      try {
        name = decodeURIComponent(nameRaw.replace(/\+/g, " "));
      } catch {
        name = nameRaw.replace(/\+/g, " ");
      }
      if (name === "cms-product") {
        removed = true;
        continue;
      }
      kept.push(segment);
    }
    if (!removed) return null;
    return `${p.pathname}${kept.length > 0 ? `?${kept.join("&")}` : ""}${p.hash}`;
  }

  function syncUrl(nextState, action) {
    if (action === "none" || instance.destroyed) return false;
    const h = historyObj();
    if (!h || typeof h.replaceState !== "function" || typeof h.pushState !== "function") {
      return false;
    }
    let url;
    try {
      url = buildUrl(locationParts(), nextState);
    } catch {
      return false;
    }
    if (url === currentUrlString()) return false;
    try {
      const state = readHistoryState();
      if (action === "push") h.pushState(state, "", url);
      else h.replaceState(state, "", url);
      return true;
    } catch {
      // Rejected history call is ignored; in-memory state stays correct.
      return false;
    }
  }

  function knownIds() {
    const snapshot = instance.snapshot;
    if (!snapshot) return { categoryIds: null, productIds: null };
    const categoryIds = new Set(snapshot.dataset.categories.byId.keys());
    categoryIds.add(OTHER_CATEGORY_ID);
    const productIds = new Set(snapshot.dataset.eligible.map((product) => product.id));
    return { categoryIds, productIds };
  }

  function sameAvailability(a, b) {
    const norm = (value) => {
      if (value === null || value === undefined) return null;
      const set = value instanceof Set ? value : new Set(Array.isArray(value) ? value : []);
      const all = ["in", "low", "avail"].every((s) => set.has(s));
      return all || set.size === 0 ? null : set;
    };
    const left = norm(a);
    const right = norm(b);
    if (left === null || right === null) return left === right;
    if (left.size !== right.size) return false;
    for (const item of left) if (!right.has(item)) return false;
    return true;
  }

  function normalizeLocationUrl() {
    const p = locationParts();
    const parsed = parseUrlState(p.search, knownIds());
    const url = buildUrl(p, parsed);
    return { parsed, url, current: currentUrlString() };
  }

  function applyUrlState(source) {
    if (instance.destroyed || !instance.snapshot) return;
    const { parsed, url, current } = normalizeLocationUrl();
    if (url !== current) {
      // Normalisation / ineligible product removal: replaceState only, state unchanged.
      syncUrl(parsed, "replace");
    }

    const prev = { ...instance.ui };
    const next = {
      q: parsed.q,
      cat: parsed.cat,
      av: parsed.av,
      sort: parsed.sort,
      product: parsed.product,
      pages: 1,
    };
    const productChanged = (prev.product ?? null) !== (next.product ?? null);
    const listChanged =
      prev.q !== next.q ||
      prev.cat !== next.cat ||
      !sameAvailability(prev.av, next.av) ||
      prev.sort !== next.sort;

    instance.ui = next;

    if (productChanged) {
      const view = ctl.view;
      if (next.product === null) {
        if (view && view.dialog && view.dialog.isOpen()) {
          ctl.suppressHistory = true;
          try {
            view.dialog.close("programmatic");
          } finally {
            ctl.suppressHistory = false;
          }
        }
      } else {
        const product = instance.snapshot.dataset.get(next.product);
        if (product && view && view.dialog) {
          ctl.suppressHistory = true;
          try {
            view.dialog.open(product, null);
          } finally {
            ctl.suppressHistory = false;
          }
        } else if (!product) {
          // Should not happen because knownIds filtered, but keep safe.
          instance.ui.product = null;
        }
      }
    }

    if (listChanged || source === "mount") {
      try {
        ctl.lastResult = runCurrentQuery();
        renderResults(ctl.lastResult);
      } catch {
        // Query/render failures are contained.
      }
    }
  }

  // ---- rendering ----

  function renderLoading() {
    teardownView();
    clearChildren(appRoot);
    const loading = createLoading({ t: instance.strings });
    appRoot.appendChild(loading.element);
    ctl.view = { loading };
    const timer = setTimeout(() => {
      if (!instance.destroyed && instance.status === "mounting") loading.showSlow();
    }, LOADING_SLOW_MS);
    ctl.timers.push(timer);
  }

  function renderFatal(code) {
    teardownView();
    renderErrorPanel(appRoot, {
      t: instance.strings,
      code,
      listeners: ctl.listeners,
      onRetry: () => {
        void handle.refresh();
      },
    });
    ctl.view = null;
  }

  function teardownView() {
    if (ctl.view && ctl.view.controls) {
      try {
        ctl.view.controls.destroy();
      } catch {
        // Ignored.
      }
    }
    if (ctl.view && ctl.view.dialog) {
      try {
        ctl.view.dialog.destroy();
      } catch {
        // Ignored.
      }
    }
    ctl.view = null;
  }

  function makeCollator() {
    try {
      return new Intl.Collator(instance.sections.ui.locale, {
        sensitivity: "base",
        numeric: true,
      });
    } catch {
      return new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
    }
  }

  function ensureShell() {
    if (ctl.view && ctl.view.shell) return ctl.view;
    teardownView();
    clearChildren(appRoot);
    const shell = createShell();
    appRoot.appendChild(shell.element);

    const updateBar = createUpdateBar({
      t: instance.strings,
      listeners: ctl.listeners,
      onRefresh: () => {
        void handle.refresh();
      },
    });
    shell.element.insertBefore(updateBar.element, shell.updateBar);
    shell.updateBar.remove();

    const notice = createNotice({ t: instance.strings });
    shell.element.insertBefore(notice.element, shell.notice);
    shell.notice.remove();

    const controls = createControls({
      t: instance.strings,
      listeners: ctl.listeners,
      searchSection: instance.sections.search,
      catalogueSection: instance.sections.catalogue,
      onSearch: (value) => {
        applyUiState({ q: String(value ?? "").trim().slice(0, 80) });
      },
      onCategory: (cat) => {
        applyUiState({ cat });
      },
      onAvailability: (av) => {
        applyUiState({ av });
      },
      onSort: (sort) => {
        applyUiState({ sort });
      },
    });
    shell.controlsSlot.appendChild(controls.element);

    const showMore = createShowMore({
      t: instance.strings,
      listeners: ctl.listeners,
      onShowMore: () => {
        instance.ui.pages += 1;
        renderResults(ctl.lastResult);
      },
    });
    shell.moreSlot.appendChild(showMore.element);

    const dialog = createDialogForView(shell);
    ctl.view = { shell, controls, updateBar, notice, showMore, cards: null, dialog };
    return ctl.view;
  }

  function bindCardsForSnapshot() {
    const view = ensureShell();
    view.cards = createCards({
      t: instance.strings,
      listeners: ctl.listeners,
      uiSection: instance.sections.ui,
      pageSize: instance.sections.catalogue.pageSize,
      currency: instance.snapshot.manifest.currency,
      locale: instance.sections.ui.locale,
      hrefFor,
      onOpen: (product, triggerEl) => {
        openProduct(product, triggerEl);
      },
    });
  }

  function renderFreshnessNow() {
    const view = ctl.view;
    if (!view || !view.shell || !instance.snapshot) return;
    renderFreshness(view.shell.freshness, {
      t: instance.strings,
      freshness: instance.snapshot.freshness,
      locale: instance.sections.ui.locale,
      timezone: instance.sections.ui.timezone,
    });
  }

  function summaryCategoryName(cat) {
    if (cat === OTHER_CATEGORY_ID) return instance.strings("categoryOther");
    const name = instance.snapshot.dataset.categoryName(cat);
    return name !== "" ? name : cat;
  }

  function renderSummary(result) {
    const view = ctl.view;
    const summaryEl = view.shell.summary;
    clearChildren(summaryEl);
    const t = instance.strings;
    summaryEl.appendChild(
      el("p", "cms-summary__count", t("resultCount", { n: result.total })),
    );
    if (instance.snapshot.dataset.eligible.length === 0) {
      summaryEl.appendChild(el("p", "cms-summary__empty", t("emptyCatalogue")));
      return;
    }
    if (result.total === 0) {
      if (result.extras.matchesIgnoringCategory > 0 && instance.ui.cat !== null) {
        summaryEl.appendChild(
          el(
            "p",
            "cms-summary__hint",
            t("noMatchesInCategory", {
              category: summaryCategoryName(instance.ui.cat),
              n: result.extras.matchesIgnoringCategory,
            }),
          ),
        );
        const button = el("button", "cms-summary__action", t("searchAll"));
        button.setAttribute("type", "button");
        listen(ctl.listeners, button, "click", () => {
          applyUiState({ cat: null });
        });
        summaryEl.appendChild(button);
      } else {
        summaryEl.appendChild(el("p", "cms-summary__hint", t("noResults")));
        const button = el("button", "cms-summary__action", t("clearFilters"));
        button.setAttribute("type", "button");
        listen(ctl.listeners, button, "click", () => {
          applyUiState({ q: "", cat: null, av: null });
        });
        summaryEl.appendChild(button);
      }
    }
  }

  function renderResults(result) {
    if (!result || !instance.snapshot || instance.destroyed) return;
    const view = ensureShell();
    if (!view.cards) bindCardsForSnapshot();
    const eligibleCount = instance.snapshot.dataset.eligible.length;
    setHidden(view.shell.controlsSlot, eligibleCount === 0);
    setHidden(view.shell.moreSlot, eligibleCount === 0);
    const orderById = new Map();
    for (const category of instance.snapshot.taxonomy.categories) {
      orderById.set(category.id, category.order);
    }
    try {
      view.controls.sync({
        q: instance.ui.q,
        sort: instance.ui.sort,
        av: instance.ui.av,
        cat: instance.ui.cat,
        defaultSort: instance.sections.catalogue.defaultSort,
        dataset: instance.snapshot.dataset,
        counts: result.counts,
        statusesPresent: result.extras.statusesPresent,
        catalogue: instance.sections.catalogue,
        collator: makeCollator(),
        orderById,
        onToggle: (status) => {
          applyUiState({ av: toggleAvailability(instance.ui.av, status) });
        },
      });
    } catch {
      // Controls rendering failure falls through to the list.
    }
    renderSummary(result);
    try {
      view.cards.renderInto(
        view.shell.grid,
        result.ordered,
        instance.ui.pages,
        instance.snapshot.images,
      );
      view.showMore.sync(view.cards.hasMore(result.ordered, instance.ui.pages));
    } catch {
      // A single card failure is contained inside createCards; a list
      // failure here leaves the previous grid in place.
    }
  }

  function runCurrentQuery() {
    return runQuery(instance.snapshot, instance.ui, {
      defaultSort: instance.sections.catalogue.defaultSort,
      locale: instance.sections.ui.locale,
    });
  }

  function applyUiState(patch, options) {
    if (instance.destroyed || !instance.snapshot) return;
    const prev = { ...instance.ui };
    const source = isObject(patch) ? patch : {};
    const next = { ...prev, ...source };
    if ("q" in source || "cat" in source || "av" in source || "sort" in source) {
      next.pages = 1;
    }
    const action = historyAction(prev, next);
    instance.ui = next;
    const historyMode = isObject(options) ? options.history : "auto";
    if (historyMode !== "none" && !ctl.suppressHistory) {
      syncUrl(next, action);
    }
    try {
      ctl.lastResult = runCurrentQuery();
      renderResults(ctl.lastResult);
    } catch {
      // Query/render failures are contained; state stays consistent.
    }
  }

  function renderReadyAfterSwap() {
    ensureShell();
    renderFreshnessNow();
    ctl.lastResult = runCurrentQuery();
    renderResults(ctl.lastResult);
    markPerf("cms:first-render");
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
      renderFatal(code);
    } catch {
      try {
        clearChildren(appRoot);
        appRoot.appendChild(el("p", "cms-error__message", "The catalogue could not be loaded."));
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
      onDataDownloaded: () => markPerf("cms:data-fetched"),
      onDataParsed: () => markPerf("cms:parsed"),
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

  // Yield to the event loop between the heavy synchronous stages so no
  // single task covers guards, dataset build, ordering and index build
  // together (G7, 14.2: no single task longer than 100 ms).
  // A MessageChannel message is a separate task without the timer clamp and
  // does not depend on timers (hosts and tests may fake them); setTimeout is
  // the fallback.
  function yieldToEventLoop() {
    return new Promise((resolve) => {
      if (typeof MessageChannel === "function") {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          channel.port1.close();
          resolve();
        };
        channel.port2.postMessage(0);
      } else {
        setTimeout(resolve, 0);
      }
    });
  }

  async function buildSnapshotFromManifest(manifestValue, loader) {
    const loaded = await loader.loadDataFiles(manifestValue);
    if (!loaded.ok) {
      const kind = FILE_KINDS.find(([name]) => name === loaded.error.file) ?? FILE_KINDS[1];
      const code = loaded.error.code === "PARSE" ? kind[2] : kind[1];
      return { ok: false, code, cause: loaded.error };
    }
    await yieldToEventLoop();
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
    logDiagnostics([...taxonomyGuard.issues, ...catalogGuard.issues, ...stockGuard.issues]);
    await yieldToEventLoop();
    const dataset = buildDataset({
      manifest: docs.manifest,
      taxonomy: taxonomyGuard.value,
      products: catalogGuard.products,
      stockItems: stockGuard.items,
      lang: instance.sections.ui.defaultLang,
      defaultLang: instance.sections.ui.defaultLang,
    });
    logDiagnostics(dataset.diagnostics);
    await yieldToEventLoop();
    // Prime the default order now, in its own task, so the first render does
    // not pay for sorting every eligible product (G7). runQuery keeps the
    // sorted order per dataset; no text query is involved so no index is needed.
    runQuery({ dataset }, { q: "", cat: null, av: null, sort: null }, {
      defaultSort: instance.sections.catalogue.defaultSort,
      locale: instance.sections.ui.locale,
    });
    await yieldToEventLoop();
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
    markPerf("cms:index-ready");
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
    if (!SCHEMA_VERSIONS_SUPPORTED.includes(rawVersion) && Number.isInteger(rawVersion)) {
      return {
        ok: false,
        code: "E_SCHEMA_UNSUPPORTED",
        cause: { code: "E_SCHEMA_UNSUPPORTED" },
        file: "manifest",
      };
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
      const code = configResult.error.code === "PARSE" ? "E_CONFIG_INVALID" : "E_CONFIG_FETCH";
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
    markPerf("cms:manifest");
    const built = await buildSnapshotFromManifest(manifestStage.manifest, loader);
    if (!built.ok) {
      const phase = built.code.startsWith("E_TAXONOMY")
        ? "taxonomy"
        : built.code.startsWith("E_CATALOG")
          ? "catalogue"
          : built.code.startsWith("E_STOCK")
            ? "stock"
            : "search index";
      return fatal(built.code, phase, built.cause);
    }
    if (instance.destroyed) return { ok: false, error: { code: "ABORT" } };
    // Keep the last index chunk and the first render in separate tasks (G7).
    await yieldToEventLoop();
    if (instance.destroyed) return { ok: false, error: { code: "ABORT" } };
    instance.snapshot = built.snapshot;
    instance.status = "ready";
    instance.ui = { q: "", cat: null, av: null, sort: null, product: null, pages: 1 };
    ctl.lastCheckMs = nowFn();
    try {
      bindCardsForSnapshot();
      renderReadyAfterSwap();
      applyUrlState("mount");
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
      instance.snapshot = {
        ...current,
        manifest: manifestStage.manifest,
        images: validatedImages(manifestStage.manifest) ?? current.images,
        freshness: getFreshness(
          manifestStage.manifest.lastSyncAt,
          nowFn(),
          instance.sections.behaviour.staleAfterHours,
        ),
      };
      instance.status = "ready";
      ctl.lastCheckMs = nowFn();
      // Manifest-only: freshness block only; the list is not re-rendered.
      renderFreshnessNow();
      if (ctl.view && ctl.view.updateBar) ctl.view.updateBar.hide();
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
    if (instance.ui.product && !built.snapshot.dataset.get(instance.ui.product)) {
      const prev = { ...instance.ui };
      instance.ui.product = null;
      if (ctl.view && ctl.view.dialog && ctl.view.dialog.isOpen()) {
        ctl.suppressHistory = true;
        try {
          ctl.view.dialog.close("programmatic");
        } finally {
          ctl.suppressHistory = false;
        }
      }
      syncUrl({ ...prev, product: null }, historyAction(prev, { ...prev, product: null }));
    }
    try {
      if (ctl.view && ctl.view.cards) ctl.view.cards.clearCache();
      bindCardsForSnapshot();
      renderReadyAfterSwap();
    } catch (error) {
      return {
        ok: false,
        code: "E_RENDER",
        cause: { code: "E_RENDER", message: error && error.message ? error.message : "render failed" },
      };
    }
    if (ctl.view && ctl.view.updateBar) ctl.view.updateBar.hide();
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
        renderFreshnessNow();
      }
      return;
    }
    if (ctl.view && ctl.view.updateBar) ctl.view.updateBar.show();
  }

  function onVisibilityChange() {
    try {
      if (documentRef.visibilityState === "visible") void checkForUpdates();
    } catch {
      // Ignored.
    }
  }

  function onPopState() {
    if (instance.destroyed || !instance.snapshot) return;
    try {
      applyUrlState("popstate");
    } catch {
      // popstate handling is defensive.
    }
  }

  function onFreshnessTimer() {
    if (instance.destroyed || !instance.snapshot || instance.status !== "ready") return;
    instance.snapshot = {
      ...instance.snapshot,
      freshness: getFreshness(
        instance.snapshot.manifest.lastSyncAt,
        nowFn(),
        instance.sections.behaviour.staleAfterHours,
      ),
    };
    renderFreshnessNow();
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
          if (ctl.view && ctl.view.notice) ctl.view.notice.hide();
          return true;
        }
        instance.status = "ready";
        emitError("E_REFRESH_FAILED", "degraded", "refresh", {
          code: result.code ?? "E_REFRESH_FAILED",
          message: result.cause && result.cause.message ? result.cause.message : "refresh failed",
        });
        if (ctl.view && ctl.view.notice) ctl.view.notice.show();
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
    // 12.7 / 5.2: never history.back(); remove only cms-product if present.
    try {
      const url = removeProductParamFromUrl();
      if (url !== null) {
        const h = historyObj();
        if (h && typeof h.replaceState === "function") {
          h.replaceState(readHistoryState(), "", url);
        }
      }
    } catch {
      // Rejected history call is ignored.
    }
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
    teardownView();
    for (const entry of ctl.listeners) {
      try {
        entry.target.removeEventListener(entry.type, entry.handler);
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
  try {
    if (globalThis.addEventListener) {
      on(globalThis, "popstate", onPopState);
    }
  } catch {
    // popstate is optional in non-browser contexts.
  }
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
