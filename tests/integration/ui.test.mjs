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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeSite({ products, stock } = {}) {
  const prods = products ?? [
    {
      id: "p1",
      name: "Alpha Tea",
      brand: "Acme",
      desc: "Leaf tea",
      category: "food",
      attrs: { pack_size: "250 g" },
      image: { id: "0123456789abcdef" },
    },
    { id: "p2", name: "Beta Biscuits", category: "snacks" },
    { id: "p3", name: "Cola", category: "drinks" },
    { id: "p4", name: "Delta Soap" },
    { id: "p5", name: "Echo Juice", category: "drinks" },
    { id: "p6", name: "Foxtrot Nuts", category: "snacks" },
    { id: "p7", name: "Golf Candy", category: "food" },
    { id: "p8", name: "Hotel Rice", category: "food" },
  ];
  const items = stock ?? {
    p1: { price: 10, a: "in" },
    p2: { price: 5.5, a: "low" },
    p3: { price: 20, a: "avail" },
    p4: { price: 30, a: "in" },
    p5: { price: 15, a: "in" },
    p6: { price: 40, a: "in" },
    p7: { price: 3.25, a: "low" },
    p8: { price: 50, a: "avail" },
  };
  const manifest = {
    schemaVersion: 1,
    datasetVersion: 1,
    business: { id: "ui-shop" },
    currency: "INR",
    lastSyncAt: new Date(Date.now() - 3600_000).toISOString(),
    images: { base: "/img/", ext: "webp", widths: [300, 800] },
    files: {
      taxonomy: { path: "taxonomy.11111111.json" },
      catalog: { path: "catalog.11111111.json", count: prods.length },
      stock: { path: "stock.11111111.json", count: Object.keys(items).length },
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
            showDescriptionOnCard: true,
          },
          search: { debounceMs: 5 },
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
          categories: [
            { id: "drinks", name: "Drinks", parent: null, order: 2 },
            { id: "food", name: "Food", parent: null, order: 1 },
            { id: "snacks", name: "Snacks", parent: "food", order: 5 },
          ],
          attributeDefs: [
            { key: "pack_size", label: "Pack size", type: "text", showOnCard: true },
          ],
        },
      },
    ],
    ["/data/catalog.11111111.json", { status: 200, body: { schemaVersion: 1, products: prods } }],
    ["/data/stock.11111111.json", { status: 200, body: { schemaVersion: 1, items } }],
  ]);
  return { routes, manifest };
}

async function setup(fn, siteOptions) {
  const dom = installFakeDom();
  const site = makeSite(siteOptions);
  const requests = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    requests.push(u);
    if (u.includes("i18n/en.json")) {
      return { ok: true, status: 200, text: async () => JSON.stringify(EN_JSON) };
    }
    const route = site.routes.get(u);
    if (!route) return { ok: false, status: 404, text: async () => "missing" };
    return {
      ok: route.status < 300,
      status: route.status,
      text: async () => JSON.stringify(route.body),
    };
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
    return await fn({ dom, site, requests, container, handle });
  } finally {
    if (handle) handle.destroy();
    globalThis.fetch = previousFetch;
    dom.restore();
  }
}

const namesOf = (c) => c.querySelectorAll(".cms-card__name").map((el) => el.textContent);
const textsOf = (c, cls) => c.querySelectorAll(cls).map((el) => el.textContent);

test("4.4: shell and controls render with labels, counts, chips and sort options", async () => {
  await setup(async ({ container }) => {
    assert.ok(container.querySelector(".cms-freshness"));
    assert.ok(container.querySelector(".cms-update-bar"));
    assert.equal(container.querySelector(".cms-search").getAttribute("type"), "search");
    assert.equal(container.querySelector(".cms-search").getAttribute("placeholder"), EN_JSON.searchPlaceholder);
    assert.ok(textsOf(container, ".cms-search__label").includes(EN_JSON.searchLabel));
    const optionTexts = textsOf(container, "option");
    assert.ok(optionTexts.includes(EN_JSON.categoryAll), optionTexts.join("|"));
    assert.ok(optionTexts.some((t) => t === "All Food (5)"), optionTexts.join("|"));
    assert.ok(optionTexts.some((t) => t === "Snacks (2)"), optionTexts.join("|"));
    assert.ok(optionTexts.some((t) => t === "Drinks (2)"), optionTexts.join("|"));
    assert.ok(optionTexts.some((t) => t === `Other (1)`), optionTexts.join("|"));
    assert.equal(container.querySelector(".cms-summary").getAttribute("aria-live"), "polite");
    assert.match(container.querySelector(".cms-summary__count").textContent, /^8 products$/);
    const chips = container.querySelectorAll(".cms-chip");
    assert.equal(chips.length, 3);
    assert.ok(chips.every((chip) => chip.getAttribute("aria-pressed") === "true"));
    const sortTexts = container.querySelector(".cms-sort").querySelectorAll("option").map((o) => o.textContent);
    assert.deepEqual(sortTexts, [EN_JSON.sortName, EN_JSON.sortPriceAsc, EN_JSON.sortPriceDesc]);
    assert.ok(container.querySelector(".cms-grid"));
    assert.ok(container.querySelector(".cms-dialog-host"));
    assert.ok(container.querySelector(".cms-more__button"));
  });
});

test("4.4: cards show brand, desc, attrs, price, badge, image and placeholder; Show more paginates", async () => {
  await setup(async ({ container }) => {
    assert.equal(namesOf(container).length, 6, "first pageSize cards only");
    assert.equal(container.querySelector(".cms-more").getAttribute("hidden"), null);
    container.querySelector(".cms-more__button").click();
    assert.equal(namesOf(container).length, 8);
    assert.equal(container.querySelector(".cms-more").getAttribute("hidden"), "");
    const firstCard = container.querySelectorAll(".cms-card")[0];
    assert.match(firstCard.textContent, /Acme/);
    assert.match(firstCard.textContent, /Leaf tea/);
    assert.match(firstCard.textContent, /250 g/);
    assert.match(firstCard.textContent, /10/);
    assert.equal(firstCard.querySelector(".cms-badge").textContent, "In Stock");
    assert.equal(firstCard.querySelector(".cms-badge").getAttribute("class"), "cms-badge cms-badge--in");
    const img = firstCard.querySelector(".cms-card__image");
    assert.equal(img.getAttribute("src"), "/img/0123456789abcdef_300.webp");
    assert.match(img.getAttribute("srcset"), /800w/);
    assert.equal(img.getAttribute("alt"), "Alpha Tea");
    assert.equal(img.getAttribute("loading"), "eager");
    const secondCard = container.querySelectorAll(".cms-card")[1];
    const tile = secondCard.querySelector(".cms-img-placeholder");
    assert.ok(tile, "imageless product shows the letter tile");
    assert.equal(tile.textContent, "B");
    assert.equal(tile.getAttribute("role"), "img");
    // Card links carry cms-product with the host parts preserved.
    const link = firstCard.querySelector(".cms-card__link");
    assert.match(link.getAttribute("href"), /cms-product=p1/);
  });
});

test("4.4: an image error replaces the img once with the placeholder", async () => {
  await setup(async ({ container }) => {
    const card = container.querySelectorAll(".cms-card")[0];
    const img = card.querySelector(".cms-card__image");
    fire(img, "error");
    fire(img, "error");
    assert.equal(card.querySelectorAll(".cms-img-placeholder").length, 1);
    assert.equal(card.querySelector(".cms-card__image"), null);
  });
});

test("4.4: search is debounced, filters without network, updates the live count and sort options", async () => {
  await setup(async ({ container, requests }) => {
    const before = requests.length;
    const input = container.querySelector(".cms-search");
    input.value = "cola";
    fire(input, "input");
    assert.equal(namesOf(container).length, 6, "debounce has not fired yet");
    await sleep(40);
    assert.deepEqual(namesOf(container), ["Cola"]);
    assert.equal(container.querySelector(".cms-summary__count").textContent, "1 product");
    assert.equal(requests.length, before, "no network request per keystroke");
    const sortTexts = container.querySelector(".cms-sort").querySelectorAll("option").map((o) => o.textContent);
    assert.equal(sortTexts[0], EN_JSON.sortBestMatch);
    input.value = "";
    fire(input, "input");
    await sleep(40);
    assert.equal(namesOf(container).length, 6);
  });
});

test("4.4/AC-07: category ANDs with text; the zero-in-category hint offers Search all categories", async () => {
  await setup(async ({ container }) => {
    const select = container.querySelector(".cms-category");
    select.value = "food";
    fire(select, "change");
    assert.deepEqual(namesOf(container), [
      "Alpha Tea",
      "Beta Biscuits",
      "Foxtrot Nuts",
      "Golf Candy",
      "Hotel Rice",
    ]);
    const input = container.querySelector(".cms-search");
    input.value = "cola";
    fire(input, "input");
    await sleep(40);
    assert.deepEqual(namesOf(container), []);
    assert.match(container.querySelector(".cms-summary__hint").textContent, /No matches in Food\. 1 in other categories\./);
    const button = container.querySelectorAll(".cms-summary__action")[0];
    assert.equal(button.textContent, EN_JSON.searchAll);
    button.click();
    assert.deepEqual(namesOf(container), ["Cola"]);
  });
});

test("4.4/AC-08: availability chips filter by status and the last on-chip cannot be switched off", async () => {
  await setup(async ({ container }) => {
    const lowChip = container.querySelectorAll(".cms-chip--low")[0];
    lowChip.click();
    assert.deepEqual(namesOf(container), ["Alpha Tea", "Cola", "Delta Soap", "Echo Juice", "Foxtrot Nuts", "Hotel Rice"]);
    assert.equal(container.querySelectorAll(".cms-chip--low")[0], lowChip, "chip node is preserved");
    assert.equal(lowChip.getAttribute("aria-pressed"), "false");
    container.querySelectorAll(".cms-chip--avail")[0].click();
    container.querySelectorAll(".cms-chip--in")[0].click();
    // avail off, then in would be the last on-chip: it cannot be switched off.
    assert.deepEqual(namesOf(container), ["Alpha Tea", "Delta Soap", "Echo Juice", "Foxtrot Nuts"]);
    assert.equal(container.querySelectorAll(".cms-chip--in")[0].getAttribute("aria-pressed"), "true");
    container.querySelectorAll(".cms-chip--in")[0].click();
    assert.equal(container.querySelectorAll(".cms-chip--in")[0].getAttribute("aria-pressed"), "true");
    container.querySelectorAll(".cms-chip--low")[0].click();
    assert.deepEqual(namesOf(container), [
      "Alpha Tea",
      "Beta Biscuits",
      "Delta Soap",
      "Echo Juice",
      "Foxtrot Nuts",
      "Golf Candy",
    ]);
  });
});

test("4.4: sort select orders by price; zero results offer Clear filters", async () => {
  await setup(async ({ container }) => {
    const sort = container.querySelector(".cms-sort");
    sort.value = "price_asc";
    fire(sort, "change");
    assert.deepEqual(namesOf(container).slice(0, 3), ["Golf Candy", "Beta Biscuits", "Alpha Tea"]);
    const input = container.querySelector(".cms-search");
    input.value = "zzzz";
    fire(input, "input");
    await sleep(40);
    assert.deepEqual(namesOf(container), []);
    assert.equal(container.querySelector(".cms-summary__hint").textContent, EN_JSON.noResults);
    const button = container.querySelectorAll(".cms-summary__action")[0];
    assert.equal(button.textContent, EN_JSON.clearFilters);
    button.click();
    assert.equal(namesOf(container).length, 6);
    assert.equal(container.querySelector(".cms-search").value, "");
  });
});

test("4.4/7.9: an empty catalogue hides controls and shows the empty text with freshness", async () => {
  await setup(
    async ({ container }) => {
      assert.equal(container.querySelectorAll(".cms-card").length, 0);
      assert.ok(container.querySelector(".cms-summary__empty").textContent.includes("No products are listed"));
      assert.equal(container.querySelector(".cms-controls-slot").getAttribute("hidden"), "");
      assert.ok(container.querySelector(".cms-freshness__line"));
    },
    { products: [], stock: {} },
  );
});

test("4.4: destroy removes listeners and timers; typing afterwards does nothing", async () => {
  const dom = installFakeDom();
  const site = makeSite();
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
  try {
    const container = dom.document.createElement("section");
    container.setAttribute("class", "cms-root");
    const fallback = dom.document.createElement("p");
    fallback.textContent = "fallback";
    container.appendChild(fallback);
    dom.document.body.appendChild(container);
    const handle = await mountCatalogue(container);
    const input = container.querySelector(".cms-search");
    handle.destroy();
    assert.equal(container.textContent, "fallback");
    input.value = "cola";
    fire(input, "input");
    await sleep(40);
    assert.equal(container.textContent, "fallback");
  } finally {
    globalThis.fetch = previousFetch;
    dom.restore();
  }
});
