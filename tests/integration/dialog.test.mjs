import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installFakeDom, fire } from "../helpers/fake-dom.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const EN_JSON = JSON.parse(
  fs.readFileSync(path.join(REPO, "cms", "src", "i18n", "en.json"), "utf8"),
);

import { mountCatalogue } from "../../cms/src/cms.js";
import * as dialogModule from "../../cms/src/ui/dialog.js";

function makeSite(uiOverrides = {}) {
  const manifest = {
    schemaVersion: 1,
    datasetVersion: 1,
    business: { id: "dlg-shop" },
    currency: "INR",
    lastSyncAt: new Date(Date.now() - 3600_000).toISOString(),
    images: { base: "/img/", ext: "webp", widths: [300, 800] },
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
            showBrand: true,
            showAvailabilityBadge: true,
            ...uiOverrides,
          },
          catalogue: { pageSize: 6, defaultSort: "name" },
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
          categories: [{ id: "food", name: "Food", parent: null }],
          attributeDefs: [
            { key: "pack_size", label: "Pack size", type: "text", showOnCard: true },
          ],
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
            {
              id: "p1",
              name: "Alpha Tea",
              brand: "Acme",
              desc: "Leaf tea desc",
              category: "food",
              attrs: { pack_size: "250 g", mystery: "hidden-value" },
              image: { id: "0123456789abcdef" },
            },
            { id: "p2", name: "Beta Biscuits", category: "food", attrs: {} },
          ],
        },
      },
    ],
    [
      "/data/stock.11111111.json",
      {
        status: 200,
        body: { schemaVersion: 1, items: { p1: { price: 10, a: "in" }, p2: { price: 5, a: "low" } } },
      },
    ],
  ]);
  return { routes };
}

async function setup(fn, uiOverrides) {
  const dom = installFakeDom();
  const site = makeSite(uiOverrides);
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
  container.setAttribute("class", "cms-root");
  const fallback = dom.document.createElement("p");
  fallback.textContent = "fallback";
  container.appendChild(fallback);
  dom.document.body.appendChild(container);
  let handle = null;
  try {
    handle = await mountCatalogue(container);
    return await fn({ dom, container, handle });
  } finally {
    if (handle) handle.destroy();
    globalThis.fetch = previousFetch;
    dom.restore();
  }
}

test("4.5: dialog.js exports createDialog with the 5.9 interface", () => {
  assert.deepEqual(Object.keys(dialogModule), ["createDialog"]);
});

test("T-DIALOG (fallback): open shows content, focuses heading, locks scroll; close restores focus", async () => {
  await setup(async ({ dom, container }) => {
    const link = container.querySelectorAll(".cms-card__link")[0];
    link.click();
    const dialog = container.querySelector(".cms-dialog");
    assert.ok(dialog, "dialog element exists in the container");
    assert.equal(dialog.getAttribute("role"), "dialog");
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.equal(dialog.getAttribute("aria-labelledby"), "cms-dialog-title");
    const backdrop = container.querySelector(".cms-dialog-backdrop");
    assert.equal(backdrop.getAttribute("hidden"), null, "fallback is visible");
    const title = container.querySelector(".cms-dialog__title");
    assert.equal(title.textContent, "Alpha Tea");
    assert.equal(dom.document.activeElement, title, "focus moved to the heading");
    assert.ok(dom.document.documentElement.classList.contains("cms-modal-open"), "scroll locked");
    const text = dialog.textContent;
    assert.match(text, /Acme/);
    assert.match(text, /Leaf tea desc/);
    assert.match(text, /Pack size: 250 g/);
    assert.ok(!text.includes("hidden-value"), "undeclared attr hidden by default");
    assert.ok(!text.includes("mystery"));
    assert.match(text, /10/);
    assert.match(text, /In Stock/);
    assert.match(text, /Last updated:/);
    const img = dialog.querySelector(".cms-dialog__image");
    assert.equal(img.getAttribute("src"), "/img/0123456789abcdef_800.webp", "largest width in dialog");
    const closeButton = dialog.querySelector(".cms-dialog__close");
    assert.equal(closeButton.textContent, "Close");
    closeButton.click();
    assert.equal(backdrop.getAttribute("hidden"), "", "closed by button");
    assert.ok(!dom.document.documentElement.classList.contains("cms-modal-open"), "scroll unlocked");
    assert.equal(dom.document.activeElement, link, "focus returned to the trigger");
  });
});

test("T-DIALOG (fallback): Esc and backdrop click close; Tab cycles inside", async () => {
  await setup(async ({ dom, container }) => {
    const link = container.querySelectorAll(".cms-card__link")[1];
    link.click();
    const dialog = container.querySelector(".cms-dialog");
    const backdrop = container.querySelector(".cms-dialog-backdrop");
    const title = container.querySelector(".cms-dialog__title");
    const closeButton = dialog.querySelector(".cms-dialog__close");
    closeButton.focus();
    const tabEvent = fire(dialog, "keydown", { key: "Tab" });
    assert.equal(dom.document.activeElement, title, "Tab from last control wraps to heading");
    const shiftTab = fire(dialog, "keydown", { key: "Tab", shiftKey: true });
    assert.equal(dom.document.activeElement, closeButton, "Shift+Tab from heading wraps to close");
    assert.ok(tabEvent && shiftTab);
    fire(dialog, "keydown", { key: "Escape" });
    assert.equal(backdrop.getAttribute("hidden"), "", "Esc closes");
    link.click();
    assert.equal(backdrop.getAttribute("hidden"), null, "reopened");
    fire(backdrop, "click", { target: backdrop });
    assert.equal(backdrop.getAttribute("hidden"), "", "backdrop click closes");
  });
});

test("T-DIALOG: undeclared attrs show only with ui.showUndeclaredAttrs", async () => {
  await setup(
    async ({ container }) => {
      container.querySelectorAll(".cms-card__link")[0].click();
      const text = container.querySelector(".cms-dialog").textContent;
      assert.match(text, /mystery: hidden-value/);
    },
    { showUndeclaredAttrs: true },
  );
});

test("T-DIALOG: destroy while open removes the scroll lock and restores the fallback", async () => {
  await setup(async ({ dom, container, handle }) => {
    container.querySelectorAll(".cms-card__link")[0].click();
    assert.ok(dom.document.documentElement.classList.contains("cms-modal-open"));
    handle.destroy();
    assert.ok(!dom.document.documentElement.classList.contains("cms-modal-open"));
    assert.equal(container.textContent, "fallback");
    assert.equal(container.querySelector(".cms-dialog"), null);
  });
});

test("T-DIALOG (fallback): a product without an image shows the letter tile", async () => {
  await setup(async ({ container }) => {
    container.querySelectorAll(".cms-card__link")[1].click();
    const dialog = container.querySelector(".cms-dialog");
    const tile = dialog.querySelector(".cms-img-placeholder");
    assert.ok(tile);
    assert.equal(tile.textContent, "B");
    assert.equal(dialog.querySelector(".cms-dialog__image"), null);
  });
});
