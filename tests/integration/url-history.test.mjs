import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installFakeDom } from "../helpers/fake-dom.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const EN_JSON = JSON.parse(
  fs.readFileSync(path.join(REPO, "cms", "src", "i18n", "en.json"), "utf8"),
);

import { mountCatalogue } from "../../cms/src/cms.js";

function makeSite() {
  const manifest = {
    schemaVersion: 1,
    datasetVersion: 1,
    business: { id: "hist-shop" },
    currency: "INR",
    lastSyncAt: new Date(Date.now() - 3600_000).toISOString(),
    images: { base: "/img/", ext: "webp", widths: [300, 800] },
    files: {
      taxonomy: { path: "taxonomy.11111111.json" },
      catalog: { path: "catalog.11111111.json", count: 3 },
      stock: { path: "stock.11111111.json", count: 3 },
    },
  };
  const routes = new Map([
    [
      "/config/site.config.json",
      {
        body: {
          schemaVersion: 1,
          paths: { data: "/data/", imageOrigins: [] },
          ui: { locale: "en-IN", timezone: "Asia/Kolkata", showBrand: true },
          catalogue: { pageSize: 6, defaultSort: "name" },
        },
      },
    ],
    ["/data/manifest.json", { body: manifest }],
    [
      "/data/taxonomy.11111111.json",
      {
        body: {
          schemaVersion: 1,
          categories: [
            { id: "food", name: "Food", parent: null },
            { id: "snacks", name: "Snacks", parent: "food" },
          ],
          attributeDefs: [],
        },
      },
    ],
    [
      "/data/catalog.11111111.json",
      {
        body: {
          schemaVersion: 1,
          products: [
            { id: "p1", name: "Alpha Tea", category: "food", attrs: {} },
            { id: "p2", name: "Beta Biscuits", category: "snacks", attrs: {} },
            { id: "p3", name: "Gamma Soap", category: "food", attrs: {} },
          ],
        },
      },
    ],
    [
      "/data/stock.11111111.json",
      {
        body: {
          schemaVersion: 1,
          items: {
            p1: { price: 10, a: "in" },
            p2: { price: 20, a: "low" },
            p3: { price: 30, a: "avail" },
          },
        },
      },
    ],
  ]);
  return { routes };
}

function namesOf(container) {
  return container
    .querySelectorAll(".cms-card__name")
    .map((node) => node.textContent)
    .sort();
}

function installGlobals({ search = "", hash = "", pathname = "/", state = null, historyImpl } = {}) {
  const calls = { push: [], replace: [], back: 0, forward: 0, go: [] };
  const listeners = new Map();
  const location = { pathname, search, hash, origin: "http://example.test" };
  const history =
    historyImpl ??
    {
      state,
      pushState(nextState, _title, url) {
        calls.push.push({ state: nextState, url });
        this.state = nextState;
        applyUrl(location, url);
      },
      replaceState(nextState, _title, url) {
        calls.replace.push({ state: nextState, url });
        this.state = nextState;
        applyUrl(location, url);
      },
      back() {
        calls.back += 1;
      },
      forward() {
        calls.forward += 1;
      },
      go(n) {
        calls.go.push(n);
      },
    };

  const addEventListener = (type, handler) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(handler);
  };
  const removeEventListener = (type, handler) => {
    const set = listeners.get(type);
    if (set) set.delete(handler);
  };
  const dispatchEvent = (event) => {
    const type = event && event.type ? event.type : "";
    for (const handler of listeners.get(type) ?? []) handler(event);
  };

  globalThis.location = location;
  globalThis.history = history;
  globalThis.addEventListener = addEventListener;
  globalThis.removeEventListener = removeEventListener;
  globalThis.dispatchEvent = dispatchEvent;

  return {
    calls,
    location,
    history,
    restore() {
      delete globalThis.location;
      delete globalThis.history;
      delete globalThis.addEventListener;
      delete globalThis.removeEventListener;
      delete globalThis.dispatchEvent;
    },
    firePopState() {
      dispatchEvent({ type: "popstate", state: history.state });
    },
  };
}

function applyUrl(location, url) {
  if (typeof url !== "string") return;
  const q = url.indexOf("?");
  const h = url.indexOf("#");
  if (h >= 0) {
    location.hash = url.slice(h);
    location.search = q >= 0 && q < h ? url.slice(q, h) : "";
    location.pathname = url.slice(0, q >= 0 && q < h ? q : h) || "/";
  } else if (q >= 0) {
    location.hash = "";
    location.search = url.slice(q);
    location.pathname = url.slice(0, q) || "/";
  } else {
    location.pathname = url || "/";
    location.search = "";
    location.hash = "";
  }
}

async function setup(fn, options = {}) {
  const dom = installFakeDom();
  const site = makeSite();
  const globals = installGlobals(options);
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("i18n/en.json")) {
      return { ok: true, status: 200, text: async () => JSON.stringify(EN_JSON) };
    }
    const route = site.routes.get(u);
    if (!route) return { ok: false, status: 404, text: async () => "missing" };
    return { ok: true, status: 200, text: async () => JSON.stringify(route.body) };
  };
  const container = dom.document.createElement("section");
  const fallback = dom.document.createElement("p");
  fallback.textContent = "fallback";
  container.appendChild(fallback);
  dom.document.body.appendChild(container);
  let handle = null;
  try {
    handle = await mountCatalogue(container);
    return await fn({ dom, container, handle, globals });
  } finally {
    if (handle) handle.destroy();
    globalThis.fetch = previousFetch;
    globals.restore();
    dom.restore();
  }
}

test("4.6: mount reads URL state and opens a valid product without pushing history", async () => {
  await setup(
    async ({ container, globals }) => {
      assert.deepEqual(namesOf(container), ["Beta Biscuits"]);
      const dialog = container.querySelector(".cms-dialog");
      assert.equal(dialog.getAttribute("aria-modal"), "true");
      assert.match(dialog.textContent, /Beta Biscuits/);
      assert.equal(globals.calls.push.length, 0, "direct link must not push");
      assert.equal(globals.calls.replace.length, 0, "valid URL must not be rewritten");
      assert.equal(globals.calls.back, 0);
    },
    { search: "?cms_cat=snacks&cms-product=p2", hash: "#contact", state: { host: 1 } },
  );
});

test("4.6: invalid cms-product is normalised with replaceState keeping host parts", async () => {
  await setup(
    async ({ globals }) => {
      assert.equal(globals.calls.push.length, 0);
      assert.equal(globals.calls.replace.length, 1);
      const call = globals.calls.replace[0];
      assert.equal(call.url, "/?utm=a%20b#contact");
      assert.deepEqual(call.state, { host: "keep" });
      assert.equal(globals.location.hash, "#contact");
      assert.equal(globals.location.search, "?utm=a%20b");
    },
    { search: "?utm=a%20b&cms-product=nope#ignored", hash: "#contact", state: { host: "keep" } },
  );
});

test("4.6: category change pushes; dialog control close replaces and never navigates", async () => {
  await setup(async ({ container, globals }) => {
    const select = container.querySelector(".cms-category");
    select.value = "snacks";
    select.dispatchEvent({ type: "change", target: select });
    assert.equal(globals.calls.push.length, 1);
    assert.equal(globals.calls.push[0].url, "/?cms_cat=snacks");
    assert.deepEqual(globals.calls.push[0].state, { host: "x" });

    container.querySelectorAll(".cms-card__link")[0].click();
    assert.equal(globals.calls.push.length, 2);
    assert.match(globals.calls.push[1].url, /cms-product=p2/);

    container.querySelector(".cms-dialog__close").click();
    assert.equal(globals.calls.replace.length, 1);
    assert.equal(globals.calls.replace[0].url, "/?cms_cat=snacks");
    assert.equal(globals.calls.back, 0);
    assert.equal(globals.calls.forward, 0);
  }, { state: { host: "x" } });
});

test("4.6: popstate derives state from the URL only and closes the dialog without history writes", async () => {
  await setup(async ({ container, globals }) => {
    container.querySelectorAll(".cms-card__link")[0].click();
    assert.equal(globals.calls.push.length, 1);
    globals.location.search = "";
    globals.firePopState();
    const backdrop = container.querySelector(".cms-dialog-backdrop");
    assert.equal(backdrop.getAttribute("hidden"), "");
    assert.deepEqual(namesOf(container), ["Alpha Tea", "Beta Biscuits", "Gamma Soap"]);
    assert.equal(globals.calls.push.length, 1);
    assert.equal(globals.calls.replace.length, 0);
    assert.equal(globals.calls.back, 0);
  }, { state: { host: 1 } });
});

test("4.6: destroy removes only cms-product and leaves other CMS params in place", async () => {
  const dom = installFakeDom();
  const site = makeSite();
  const globals = installGlobals({
    search: "?utm=1&cms_q=tea&cms-product=p1",
    hash: "#h",
    state: { keep: true },
  });
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("i18n/en.json")) {
      return { ok: true, status: 200, text: async () => JSON.stringify(EN_JSON) };
    }
    const route = site.routes.get(u);
    if (!route) return { ok: false, status: 404, text: async () => "missing" };
    return { ok: true, status: 200, text: async () => JSON.stringify(route.body) };
  };
  const container = dom.document.createElement("section");
  container.appendChild(dom.document.createElement("p"));
  dom.document.body.appendChild(container);
  try {
    const handle = await mountCatalogue(container);
    handle.destroy();
    assert.equal(globals.calls.replace.length >= 1, true);
    const last = globals.calls.replace[globals.calls.replace.length - 1];
    assert.equal(last.url, "/?utm=1&cms_q=tea#h");
    assert.deepEqual(last.state, { keep: true });
    assert.equal(globals.calls.back, 0);
  } finally {
    globalThis.fetch = previousFetch;
    globals.restore();
    dom.restore();
  }
});

test("T-URL-HIST-5: a rejected history call is caught and the CMS keeps working", async () => {
  let pushCalls = 0;
  const brokenHistory = {
    state: { host: true },
    pushState() {
      pushCalls += 1;
      throw new Error("blocked");
    },
    replaceState() {
      throw new Error("blocked");
    },
  };
  await setup(async ({ container, globals }) => {
    const select = container.querySelector(".cms-category");
    select.value = "snacks";
    select.dispatchEvent({ type: "change", target: select });
    assert.equal(pushCalls, 1);
    assert.deepEqual(namesOf(container), ["Beta Biscuits"], "UI still updated");
    container.querySelectorAll(".cms-card__link")[0].click();
    const dialog = container.querySelector(".cms-dialog");
    assert.match(dialog.textContent, /Beta Biscuits/, "dialog still opens");
    assert.equal(globals.calls.back, 0);
  }, { historyImpl: brokenHistory, state: { host: true } });
});
