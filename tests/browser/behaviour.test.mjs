// Step 6.1: behaviour in a real browser (T-SEARCH-UI, T-FILTER / T-SORT,
// Show more, empty and zero-result states, T-IMAGE-FALLBACK).
// DOM order is compared against runQuery over a snapshot built in Node
// from the same files (tests/helpers/expectation.mjs), i.e. "results
// follow the order of the unit-tested search function" (14.4).
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  REPO,
  cardIds,
  gotoHost,
  launchBrowser,
  startMappedServer,
  startSiteServer,
  trackPage,
  waitForCardIds,
  waitForCards,
} from "../helpers/browser.mjs";
import { expectedIds, loadExpectationSnapshot } from "../helpers/expectation.mjs";

const SUNRISE = path.join(REPO, "sites", "sunrise-kirana");
const QUERY_OPTS = { defaultSort: "name", locale: "en-IN" };
const PAGE = 24;

async function openSunrise(browser) {
  const server = await startSiteServer(SUNRISE);
  const context = await browser.newContext();
  const page = await context.newPage();
  const tracked = trackPage(page);
  await page.goto(`${server.origin}/`, { waitUntil: "networkidle" });
  await waitForCards(page);
  return { server, context, page, tracked };
}

async function closeAll(site) {
  await site.context.close();
  await site.server.close();
}

test("6.1 T-SEARCH-UI: typing makes no network requests and results follow runQuery order", async () => {
  const snapshot = await loadExpectationSnapshot(SUNRISE);
  const browser = await launchBrowser();
  const site = await openSunrise(browser);
  try {
    const { page, tracked } = site;
    const search = page.locator(".cms-search");
    await search.click();

    // Type slower than one keystroke per debounce window is not needed:
    // each keystroke resets the 130 ms debounce, so no search (and no
    // network request of any kind) may happen while typing.
    const beforeType = tracked.requests.length;
    await page.keyboard.type("turmeric", { delay: 40 });
    const duringType = tracked.requests.slice(beforeType);
    assert.deepEqual(duringType, [], `network requests while typing: ${duringType.join(", ")}`);

    const expected = expectedIds(snapshot, { q: "turmeric" }, QUERY_OPTS);
    assert.ok(expected.total > 0, "turmeric must match something in the seed");
    await waitForCardIds(page, expected.ids.slice(0, PAGE));
    assert.deepEqual(await cardIds(page), expected.ids.slice(0, PAGE));
    const summary = await page.locator(".cms-summary__count").textContent();
    assert.match(summary, new RegExp(`^${expected.total} products?$`));

    // Multi-token AND across fields (brand tokens), still no data refetch.
    const beforeSecond = tracked.requests.length;
    await search.fill("harvest gold");
    const expected2 = expectedIds(snapshot, { q: "harvest gold" }, QUERY_OPTS);
    assert.ok(expected2.total > 0 && expected2.total <= PAGE);
    await waitForCardIds(page, expected2.ids);
    assert.deepEqual(await cardIds(page), expected2.ids);
    const dataRefetches = tracked.requests
      .slice(beforeSecond)
      .filter((u) => /\/data\/(catalog|stock|taxonomy)\./.test(u));
    assert.deepEqual(dataRefetches, [], "search must never refetch data files");

    await search.fill("");
    const all = expectedIds(snapshot, {}, QUERY_OPTS);
    await waitForCardIds(page, all.ids.slice(0, PAGE));

    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await closeAll(site);
    await browser.close();
  }
});

test("6.1 T-FILTER: category ANDs with text and the zero-result hint offers Search all categories", async () => {
  const snapshot = await loadExpectationSnapshot(SUNRISE);
  const browser = await launchBrowser();
  const site = await openSunrise(browser);
  try {
    const { page } = site;

    // Child category, then aggregate parent category (includes children).
    await page.locator(".cms-category").selectOption("biscuits");
    const biscuits = expectedIds(snapshot, { cat: "biscuits" }, QUERY_OPTS);
    await waitForCardIds(page, biscuits.ids.slice(0, PAGE));
    await page.locator(".cms-category").selectOption("snacks");
    const snacks = expectedIds(snapshot, { cat: "snacks" }, QUERY_OPTS);
    await waitForCardIds(page, snacks.ids.slice(0, PAGE));
    assert.ok(snacks.total > biscuits.total, "snacks (parent) must include biscuits and namkeen");

    // Text AND category with no overlap: hint + Search all categories.
    await page.locator(".cms-category").selectOption("beverages");
    await page.locator(".cms-search").fill("turmeric");
    await page.waitForFunction(() => document.querySelectorAll(".cms-card").length === 0);
    const hint = await page.locator(".cms-summary__hint").textContent();
    assert.match(hint, /No matches in Beverages\./);
    const action = page.locator(".cms-summary__action");
    assert.equal(await action.textContent(), "Search all categories");
    await action.click();
    const turmeric = expectedIds(snapshot, { q: "turmeric" }, QUERY_OPTS);
    await waitForCardIds(page, turmeric.ids.slice(0, PAGE));

    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await closeAll(site);
    await browser.close();
  }
});

test("6.1 T-FILTER availability chips: only present statuses, toggling filters the list", async () => {
  const snapshot = await loadExpectationSnapshot(SUNRISE);
  const browser = await launchBrowser();
  const site = await openSunrise(browser);
  try {
    const { page } = site;
    const chips = page.locator(".cms-chip");
    assert.equal(await chips.count(), 3, "seed has in, low and avail present");

    // All on by default (av = null). Toggling "In Stock" off leaves low+avail.
    await page.locator(".cms-chip--in").click();
    const withoutIn = expectedIds(snapshot, { av: new Set(["low", "avail"]) }, QUERY_OPTS);
    await waitForCardIds(page, withoutIn.ids.slice(0, PAGE));
    assert.equal(await page.locator(".cms-chip--in").getAttribute("aria-pressed"), "false");

    // Restore all-on by toggling it back.
    await page.locator(".cms-chip--in").click();
    const all = expectedIds(snapshot, {}, QUERY_OPTS);
    await waitForCardIds(page, all.ids.slice(0, PAGE));

    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await closeAll(site);
    await browser.close();
  }
});

test("6.1 T-SORT: explicit sorts reorder deterministically as runQuery computes", async () => {
  const snapshot = await loadExpectationSnapshot(SUNRISE);
  const browser = await launchBrowser();
  const site = await openSunrise(browser);
  try {
    const { page } = site;
    for (const sort of ["price_asc", "price_desc", "name"]) {
      await page.locator(".cms-sort").selectOption(sort);
      const expected = expectedIds(snapshot, { sort }, QUERY_OPTS);
      await waitForCardIds(page, expected.ids.slice(0, PAGE));
      assert.deepEqual(await cardIds(page), expected.ids.slice(0, PAGE), `sort ${sort}`);
    }
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await closeAll(site);
    await browser.close();
  }
});

test("6.1 Show more and zero-result Clear filters", async () => {
  const snapshot = await loadExpectationSnapshot(SUNRISE);
  const eligible = snapshot.dataset.eligible.length;
  const browser = await launchBrowser();
  const site = await openSunrise(browser);
  try {
    const { page } = site;
    assert.equal(await page.locator(".cms-card").count(), PAGE);
    await page.locator(".cms-more__button").click();
    await page.waitForFunction(
      (n) => document.querySelectorAll(".cms-card").length === n,
      Math.min(eligible, PAGE * 2),
    );
    if (eligible > PAGE * 2) {
      await page.locator(".cms-more__button").click();
      await page.waitForFunction(
        (n) => document.querySelectorAll(".cms-card").length === n,
        eligible,
      );
      assert.equal(await page.locator(".cms-more__button").isVisible(), false);
    }

    await page.locator(".cms-search").fill("zzzz-no-match");
    await page.waitForFunction(() => document.querySelectorAll(".cms-card").length === 0);
    assert.equal(
      await page.locator(".cms-summary__hint").textContent(),
      "No products match your search.",
    );
    const clear = page.locator(".cms-summary__action");
    assert.equal(await clear.textContent(), "Clear filters");
    await clear.click();
    const all = expectedIds(snapshot, {}, QUERY_OPTS);
    await waitForCardIds(page, all.ids.slice(0, PAGE));

    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await closeAll(site);
    await browser.close();
  }
});

test("6.1 empty catalogue state (empty-catalogue scenario): message, controls hidden, freshness shown", async () => {
  const server = await startMappedServer({
    dataRoot: path.join(REPO, "fixtures", "scenarios", "empty-catalogue"),
  });
  const browser = await launchBrowser();
  const context = await browser.newContext();
  const page = await context.newPage();
  const tracked = trackPage(page);
  try {
    await gotoHost(page, server.origin);
    await page.waitForSelector(".cms-summary__empty");
    assert.equal(
      await page.locator(".cms-summary__empty").textContent(),
      "No products are listed in this catalogue right now.",
    );
    assert.equal(await page.locator(".cms-card").count(), 0);
    const controlsSlot = page.locator(".cms-controls-slot");
    assert.equal(await controlsSlot.getAttribute("hidden"), "", "controls slot must be hidden");
    assert.equal(await page.locator(".cms-controls .cms-search").isVisible(), false);
    const line = await page.locator(".cms-freshness__line").textContent();
    assert.match(line, /Last updated/);
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
    await browser.close();
    await server.close();
  }
});

test("6.1 T-IMAGE-FALLBACK: imageless product shows the letter tile with no image request", async () => {
  const browser = await launchBrowser();
  const site = await openSunrise(browser);
  try {
    const { page, tracked } = site;
    await page.locator(".cms-search").fill("barfi");
    await page.waitForFunction(() => document.querySelectorAll(".cms-card").length === 1);
    const card = page.locator(".cms-card").first();
    const placeholder = card.locator(".cms-img-placeholder");
    assert.equal(await placeholder.count(), 1);
    assert.equal(await card.locator("img.cms-card__image").count(), 0);
    assert.equal(await placeholder.locator(".cms-img-placeholder__letter").textContent(), "F");
    assert.equal(await placeholder.getAttribute("aria-label"), "No image available");
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await closeAll(site);
    await browser.close();
  }
});

test("6.1 T-IMAGE-FALLBACK: a failed image load is replaced once by the letter tile", async () => {
  const server = await startSiteServer(SUNRISE);
  const browser = await launchBrowser();
  const context = await browser.newContext();
  const page = await context.newPage();
  const tracked = trackPage(page);
  const imageRequests = [];
  await page.route("**/*.webp", async (route) => {
    imageRequests.push(route.request().url());
    await route.abort();
  });
  try {
    await page.goto(`${server.origin}/`, { waitUntil: "networkidle" });
    await waitForCards(page);
    // Every card image fails; the error handler swaps in the placeholder.
    // Card images are lazy (loading="lazy"): the browser only requests the ones near the viewport,
    // and how far ahead it looks differs between machines and network profiles. Only the first
    // cards (always visible) are asserted; the rest are checked once they are scrolled into view.
    await page.waitForFunction(
      () => {
        const cards = [...document.querySelectorAll(".cms-card")].slice(0, 4);
        return (
          cards.length === 4 &&
          cards.every(
            (c) => c.querySelector("img.cms-card__image") === null && c.querySelector(".cms-img-placeholder") !== null,
          )
        );
      },
      null,
      { timeout: 15000 },
    );
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction(
      () => {
        const last = [...document.querySelectorAll(".cms-card")].slice(-4);
        return last.length > 0 && last.every((c) => c.querySelector("img.cms-card__image") === null);
      },
      null,
      { timeout: 15000 },
    );
    const firstName = await page.locator(".cms-card__name").first().textContent();
    const letter = await page
      .locator(".cms-card .cms-img-placeholder__letter")
      .first()
      .textContent();
    assert.equal(letter, firstName.trim().charAt(0).toUpperCase());
    // No retry storm: at most one request per rendered card image. Several cards may share one image
    // URL (E-22), so the same URL can legitimately be requested once per card.
    const renderedCards = await page.locator(".cms-card").count();
    assert.ok(
      imageRequests.length <= renderedCards,
      `${imageRequests.length} image requests for ${renderedCards} cards (retry storm?)`,
    );
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
    await browser.close();
    await server.close();
  }
});
