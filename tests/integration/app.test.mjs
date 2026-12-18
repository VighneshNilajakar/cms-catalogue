import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installFakeDom, fire } from "../helpers/fake-dom.mjs";
import { startServer } from "../../tools/serve.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const EN_JSON = JSON.parse(
  fs.readFileSync(path.join(REPO, "cms", "src", "i18n", "en.json"), "utf8"),
);

import * as cmsEntry from "../../cms/src/cms.js";

const { mountCatalogue } = cmsEntry;

function iso(ms) {
  return new Date(ms).toISOString();
}

function makeSite({ lastSyncAt } = {}) {
  const manifest = {
    schemaVersion: 1,
    datasetVersion: 1,
    business: { id: "fake-shop" },
    currency: "INR",
    lastSyncAt: lastSyncAt ?? iso(Date.now() - 3600_000),
    publishedAt: iso(Date.now()),
    images: { base: "/img/", ext: "webp", widths: [300] },
    files: {
      taxonomy: { path: "taxonomy.11111111.json" },
      catalog: { path: "catalog.11111111.json", count: 2 },
      stock: { path: "stock.11111111.json", count: 2 },
    },
  };
  const routes = new Map([
    [
      "/config/site.config.json",
      {
        status: 200,
        body: {
          schemaVersion: 1,
          paths: { data: "/data/", imageOrigins: [] },
          ui: {
            locale: "en-IN",
            timezone: "Asia/Kolkata",
            theme: { primary: "#112233" },
          },
          catalogue: { pageSize: 6, defaultSort: "name" },
          behaviour: { updateCheckMinutes: 5, staleAfterHours: 36 },
        },
      },
    ],
    ["/data/manifest.json", { status: 200, body: manifest }],
    [
      "/data/taxonomy.11111111.json",
      {
        status: 200,
        body: {
          schemaVersion: 1,
          categories: [
            { id: "food", name: "Food" },
            { id: "snacks", name: "Snacks", parent: "food" },
          ],
          attributeDefs: [],
        },
      },
    ],
    [
      "/data/catalog.11111111.json",
      {
        status: 200,
        body: {
          schemaVersion: 1,
          products: [
            { id: "p1", name: "Alpha Tea", category: "food", brand: "Acme" },
            { id: "p2", name: "Beta Biscuits", category: "snacks" },
          ],
        },
      },
    ],
    [
      "/data/stock.11111111.json",
      {
        status: 200,
        body: { schemaVersion: 1, items: { p1: { price: 10, a: "in" }, p2: { price: 5.5, a: "low" } } },
      },
    ],
  ]);
  return { routes, manifest };
}

function installFetch(routes, requests) {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const u = String(url);
    requests.push(u);
    if (u.includes("i18n/en.json")) {
      return { ok: true, status: 200, text: async () => JSON.stringify(EN_JSON) };
    }
    const route = routes.get(u);
    if (!route) return { ok: false, status: 404, text: async () => "missing" };
    return {
      ok: route.status >= 200 && route.status < 300,
      status: route.status,
      text: async () => (typeof route.body === "string" ? route.body : JSON.stringify(route.body)),
    };
  };
  return () => {
    globalThis.fetch = previous;
  };
}

async function setup(fn, siteOptions) {
  const dom = installFakeDom();
  const site = makeSite(siteOptions);
  const requests = [];
  const restoreFetch = installFetch(site.routes, requests);
  const handles = [];
  const makeContainer = () => {
    const container = dom.document.createElement("section");
    container.setAttribute("class", "cms-root");
    const fallback = dom.document.createElement("p");
    fallback.textContent = "fallback content";
    container.appendChild(fallback);
    dom.document.body.appendChild(container);
    return container;
  };
  const mount = async (container) => {
    const handle = await mountCatalogue(container);
    handles.push(handle);
    return handle;
  };
  try {
    return await fn({ dom, site, requests, makeContainer, mount, handles });
  } finally {
    for (const handle of handles) {
      try {
        handle.destroy();
      } catch {
        // Already destroyed.
      }
    }
    restoreFetch();
    dom.restore();
  }
}

function eventsOf(container, type) {
  return container.events.filter((e) => e.type === type).map((e) => e.detail);
}

function namesOf(container) {
  return container.querySelectorAll(".cms-card__name").map((el) => el.textContent);
}

test("4.3: cms.js exports exactly mountCatalogue", () => {
  assert.deepEqual(Object.keys(cmsEntry), ["mountCatalogue"]);
});

test("4.3/A-08: handle version parity with cms/VERSION", async () => {
  const versionFile = fs.readFileSync(path.join(REPO, "cms", "VERSION"), "utf8").trim();
  await setup(async ({ makeContainer, mount }) => {
    const handle = await mount(makeContainer());
    assert.equal(handle.version, versionFile);
    handle.destroy();
  });
});

test("4.3: mount resolves a handle, renders products, fires cms:ready, never rejects", async () => {
  await setup(async ({ makeContainer, mount, site }) => {
    const container = makeContainer();
    const handle = await mount(container);
    assert.equal(handle.version, "1.0.0");
    assert.equal(typeof handle.destroy, "function");
    assert.equal(typeof handle.refresh, "function");
    assert.deepEqual(namesOf(container), ["Alpha Tea", "Beta Biscuits"]);
    const ready = eventsOf(container, "cms:ready");
    assert.equal(ready.length, 1);
    assert.equal(ready[0].reason, "mount");
    assert.equal(ready[0].datasetVersion, 1);
    assert.equal(ready[0].businessId, "fake-shop");
    assert.equal(ready[0].eligibleCount, 2);
    assert.equal(ready[0].catalogueCount, 2);
    assert.equal(ready[0].freshness.state, "fresh");
    assert.equal(container.querySelector(".cms-freshness__banner"), null);
    assert.ok(container.querySelector(".cms-freshness__line").textContent.startsWith("Last updated:"));
    assert.equal(container.style.getPropertyValue("--cms-primary"), "#112233");
    assert.equal(container.querySelector(".cms-loading"), null);
    handle.destroy();
    assert.equal(container.textContent, "fallback content");
    assert.equal(container.style.getPropertyValue("--cms-primary"), "");
    assert.equal(await handle.refresh(), false);
    handle.destroy(); // idempotent
  });
});

test("4.3/F-04: config fetch failure is fatal, requests no dataset, resolves", async () => {
  await setup(async ({ makeContainer, mount, site, requests }) => {
    site.routes.delete("/config/site.config.json");
    const container = makeContainer();
    const handle = await mount(container);
    assert.ok(handle);
    const errors = eventsOf(container, "cms:error");
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, "E_CONFIG_FETCH");
    assert.equal(errors[0].severity, "fatal");
    assert.ok(!requests.some((u) => u.startsWith("/data/")), JSON.stringify(requests));
    assert.match(container.querySelector(".cms-error__message").textContent, /connection/);
  });
});

test("4.3/F-05: mandatory config failure is E_CONFIG_INVALID and requests no dataset", async () => {
  await setup(async ({ makeContainer, mount, site, requests }) => {
    site.routes.set("/config/site.config.json", { status: 200, body: { schemaVersion: 1 } });
    const container = makeContainer();
    await mount(container);
    assert.equal(eventsOf(container, "cms:error")[0].code, "E_CONFIG_INVALID");
    assert.ok(!requests.some((u) => u.startsWith("/data/")));
  });
});

test("4.3/F-11: unsupported manifest schemaVersion is E_SCHEMA_UNSUPPORTED with file", async () => {
  await setup(async ({ makeContainer, mount, site }) => {
    site.routes.set("/data/manifest.json", {
      status: 200,
      body: { ...site.manifest, schemaVersion: 2 },
    });
    const container = makeContainer();
    await mount(container);
    const [event] = eventsOf(container, "cms:error");
    assert.equal(event.code, "E_SCHEMA_UNSUPPORTED");
    assert.equal(event.file, "manifest");
    assert.equal(container.querySelector(".cms-error__message").textContent, EN_JSON.errorSchema);
  });
});

test("4.3/F-25: strings failure is degraded; the catalogue still becomes ready", async () => {
  const dom = installFakeDom();
  const site = makeSite();
  const requests = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    requests.push(u);
    if (u.includes("i18n/en.json")) return { ok: false, status: 404, text: async () => "no" };
    const route = site.routes.get(u);
    if (!route) return { ok: false, status: 404, text: async () => "missing" };
    return {
      ok: route.status < 300,
      status: route.status,
      text: async () => JSON.stringify(route.body),
    };
  };
  try {
    const container = dom.document.createElement("section");
    container.setAttribute("class", "cms-root");
    dom.document.body.appendChild(container);
    const handle = await mountCatalogue(container);
    assert.equal(eventsOf(container, "cms:ready").length, 1);
    const [event] = eventsOf(container, "cms:error");
    assert.equal(event.code, "E_STRINGS_FETCH");
    assert.equal(event.severity, "degraded");
    assert.deepEqual(namesOf(container), ["Alpha Tea", "Beta Biscuits"]);
    handle.destroy();
  } finally {
    globalThis.fetch = previous;
    dom.restore();
  }
});

test("4.3/F-01: a missing required feature shows E_BROWSER_UNSUPPORTED and makes no requests", async () => {
  await setup(async ({ makeContainer, requests }) => {
    const saved = globalThis.fetch;
    globalThis.fetch = undefined;
    try {
      const container = makeContainer();
      const handle = await mountCatalogue(container);
      const [event] = eventsOf(container, "cms:error");
      assert.equal(event.code, "E_BROWSER_UNSUPPORTED");
      assert.equal(handle.version, "1.0.0");
    } finally {
      globalThis.fetch = saved;
    }
    assert.equal(requests.length, 0);
  });
});

test("4.3/F-03: a second container gets E_MULTIPLE_INSTANCES; the first is unaffected", async () => {
  await setup(async ({ makeContainer, mount }) => {
    const first = makeContainer();
    const firstHandle = await mount(first);
    const second = makeContainer();
    const secondHandle = await mount(second);
    const [event] = eventsOf(second, "cms:error");
    assert.equal(event.code, "E_MULTIPLE_INSTANCES");
    assert.equal(second.querySelector(".cms-error__message").textContent, EN_JSON.errorMultiple);
    assert.deepEqual(namesOf(first), ["Alpha Tea", "Beta Biscuits"]);
    assert.equal(await secondHandle.refresh(), false);
    secondHandle.destroy();
    assert.equal(second.textContent, "fallback content");
    firstHandle.destroy();
  });
});

test("4.3: remounting the same container destroys the first instance and mounts anew", async () => {
  await setup(async ({ makeContainer, mount, handles }) => {
    const container = makeContainer();
    const firstHandle = await mount(container);
    const secondHandle = await mount(container);
    assert.equal(eventsOf(container, "cms:ready").length, 2);
    assert.deepEqual(namesOf(container), ["Alpha Tea", "Beta Biscuits"]);
    assert.equal(await firstHandle.refresh(), false);
    secondHandle.destroy();
  });
});

test("T-REFRESH: a datasetVersion change builds the new index before swapping and resolves true", async () => {
  await setup(async ({ makeContainer, mount, site }) => {
    const container = makeContainer();
    const handle = await mount(container);
    const manifestV2 = {
      ...site.manifest,
      datasetVersion: 2,
      files: {
        taxonomy: { path: "taxonomy.22222222.json" },
        catalog: { path: "catalog.22222222.json", count: 1 },
        stock: { path: "stock.22222222.json", count: 1 },
      },
    };
    site.routes.set("/data/manifest.json", { status: 200, body: manifestV2 });
    site.routes.set("/data/taxonomy.22222222.json", {
      status: 200,
      body: { schemaVersion: 1, categories: [{ id: "food", name: "Food" }], attributeDefs: [] },
    });
    site.routes.set("/data/catalog.22222222.json", {
      status: 200,
      body: { schemaVersion: 1, products: [{ id: "p9", name: "Gamma Juice", category: "food" }] },
    });
    site.routes.set("/data/stock.22222222.json", {
      status: 200,
      body: { schemaVersion: 1, items: { p9: { price: 20, a: "in" } } },
    });
    assert.equal(await handle.refresh(), true);
    assert.deepEqual(namesOf(container), ["Gamma Juice"]);
    const ready = eventsOf(container, "cms:ready");
    assert.equal(ready[ready.length - 1].reason, "refresh");
    assert.equal(ready[ready.length - 1].datasetVersion, 2);
    handle.destroy();
  });
});

test("AC-13/T-REFRESH: a failed refresh keeps the old snapshot and list identical", async () => {
  await setup(async ({ makeContainer, mount, site }) => {
    const container = makeContainer();
    const handle = await mount(container);
    const before = namesOf(container);
    const manifestV2 = {
      ...site.manifest,
      datasetVersion: 2,
      files: {
        taxonomy: { path: "taxonomy.22222222.json" },
        catalog: { path: "catalog.22222222.json", count: 1 },
        stock: { path: "stock.22222222.json", count: 1 },
      },
    };
    site.routes.set("/data/manifest.json", { status: 200, body: manifestV2 });
    site.routes.set("/data/catalog.22222222.json", { status: 500, body: "down" });
    site.routes.set("/data/taxonomy.22222222.json", {
      status: 200,
      body: { schemaVersion: 1, categories: [], attributeDefs: [] },
    });
    site.routes.set("/data/stock.22222222.json", {
      status: 200,
      body: { schemaVersion: 1, items: {} },
    });
    assert.equal(await handle.refresh(), false);
    assert.deepEqual(namesOf(container), before);
    const [event] = eventsOf(container, "cms:error").filter((e) => e.code === "E_REFRESH_FAILED");
    assert.ok(event, "E_REFRESH_FAILED fired");
    assert.equal(event.cause, "E_CATALOG_FETCH");
    assert.equal(event.severity, "degraded");
    assert.equal(container.querySelector(".cms-notice").getAttribute("hidden"), null);
    assert.match(container.querySelector(".cms-notice").textContent, /Could not refresh/);
    handle.destroy();
  });
});

test("AC-14/T-REFRESH: a manifest-only update shares data, updates freshness, no update bar, no data refetch", async () => {
  const realNow = Date.now;
  let mockNow = realNow();
  const dom = installFakeDom();
  const site = makeSite({ lastSyncAt: iso(mockNow - 3600_000) });
  const requests = [];
  const restoreFetch = installFetch(site.routes, requests);
  Date.now = () => mockNow;
  try {
    const container = dom.document.createElement("section");
    container.setAttribute("class", "cms-root");
    dom.document.body.appendChild(container);
    const handle = await mountCatalogue(container);
    assert.deepEqual(namesOf(container), ["Alpha Tea", "Beta Biscuits"]);
    const dataRequestsBefore = requests.filter((u) => u.startsWith("/data/")).length;
    // Same datasetVersion, newer lastSyncAt (now stale under the new clock).
    mockNow += 40 * 3600_000;
    site.routes.set("/data/manifest.json", {
      status: 200,
      body: { ...site.manifest, lastSyncAt: iso(mockNow - 40 * 3600_000) },
    });
    dom.document.dispatchEvent({ type: "visibilitychange" });
    // Give the async check a turn (fetch stubs resolve immediately).
    await new Promise((r) => setTimeout(r, 20));
    const dataRequestsAfter = requests.filter((u) => u.startsWith("/data/")).length;
    assert.equal(dataRequestsAfter, dataRequestsBefore + 1, "only the manifest was refetched");
    assert.ok(
      container.querySelector(".cms-freshness__banner")?.textContent.includes("Stock information"),
      "freshness block updated in place",
    );
    assert.equal(container.querySelector(".cms-update-bar").getAttribute("hidden"), "");
    assert.deepEqual(namesOf(container), ["Alpha Tea", "Beta Biscuits"]);
    handle.destroy();
  } finally {
    Date.now = realNow;
    restoreFetch();
    dom.restore();
  }
});

test("AC-15/T-REFRESH: a visibility check with a new datasetVersion shows the update bar only", async () => {
  const realNow = Date.now;
  let mockNow = realNow();
  const dom = installFakeDom();
  const site = makeSite({ lastSyncAt: iso(mockNow - 3600_000) });
  const requests = [];
  const restoreFetch = installFetch(site.routes, requests);
  Date.now = () => mockNow;
  try {
    const container = dom.document.createElement("section");
    container.setAttribute("class", "cms-root");
    dom.document.body.appendChild(container);
    const handle = await mountCatalogue(container);
    mockNow += 31 * 60000;
    site.routes.set("/data/manifest.json", {
      status: 200,
      body: { ...site.manifest, datasetVersion: 2 },
    });
    fire(dom.document, "visibilitychange");
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(container.querySelector(".cms-update-bar").getAttribute("hidden"), null);
    assert.match(container.querySelector(".cms-update-bar").textContent, /has been updated/);
    assert.deepEqual(namesOf(container), ["Alpha Tea", "Beta Biscuits"]);
    handle.destroy();
  } finally {
    Date.now = realNow;
    restoreFetch();
    dom.restore();
  }
});

test("4.3: mount against the real serve.mjs sunrise-kirana site renders 24 cards", async () => {
  const dom = installFakeDom();
  const server = await startServer(path.join(REPO, "sites", "sunrise-kirana"), { port: 0 });
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (url, options) => {
    const u = String(url);
    if (u.includes("i18n/en.json")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        text: async () => JSON.stringify(EN_JSON),
      });
    }
    return previousFetch(new URL(u, `http://127.0.0.1:${server.port}`), options);
  };
  try {
    const container = dom.document.createElement("section");
    container.setAttribute("class", "cms-root");
    const fallback = dom.document.createElement("p");
    fallback.textContent = "fallback";
    container.appendChild(fallback);
    dom.document.body.appendChild(container);
    const handle = await mountCatalogue(container);
    const ready = eventsOf(container, "cms:ready");
    assert.equal(ready.length, 1);
    assert.ok(ready[0].eligibleCount >= 24, `eligible ${ready[0].eligibleCount}`);
    assert.equal(namesOf(container).length, 24);
    assert.equal(handle.version, "1.0.0");
    assert.equal(await handle.refresh(), true);
    handle.destroy();
    assert.equal(container.textContent, "fallback");
  } finally {
    globalThis.fetch = previousFetch;
    await server.close();
    dom.restore();
  }
});
