// Step 6.6: refresh and version change in a real browser (7.6, 7.7):
// update bar on the visibility check, atomic swap with UI state kept,
// failed refresh keeps the previous snapshot, a new manifest seen
// before one of its files recovers through the 7.6 restart, and the
// manifest-only row changes only the freshness line (AC-13/14/15/36).
//
// The mapped server serves the scenario's primary snapshot; a route
// handler flips /data/manifest.json to the scenario's manifest.alt.json
// (version-change / manifest-only-update) at the moment the test wants
// the "new publication" to appear. Playwright's clock is installed (not
// paused) at a fixed instant so loader retry/debounce timers still run
// in real time — a frozen clock deadlocks the 800 ms retry sleep on the
// abort path (measured) — and fastForward(31 min) satisfies the
// 30-minute update-check interval without touching the scenario config.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  REPO,
  launchBrowser,
  startMappedServer,
  trackPage,
} from "../helpers/browser.mjs";

const BANNER_TEXT = "The catalogue has been updated.";

let browser;

before(async () => {
  browser = await launchBrowser();
});

after(async () => {
  await browser.close();
});

async function readAltManifest(scenario) {
  const raw = await readFile(
    path.join(REPO, "fixtures", "scenarios", scenario, "data", "manifest.alt.json"),
    "utf8",
  );
  return raw;
}

async function loadScenario(scenario, { nowIso, manifestRoute }) {
  const server = await startMappedServer({
    dataRoot: path.join(REPO, "fixtures", "scenarios", scenario),
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const tracked = trackPage(page);
  await page.clock.install({ time: new Date(nowIso) });
  if (manifestRoute) await page.route("**/data/manifest.json", manifestRoute);
  await page.goto(`${server.origin}/tests/browser/host.html`, { waitUntil: "networkidle" });
  await page.waitForSelector(".cms-card", { timeout: 30000 });
  return { server, context, page, tracked };
}

async function visibilityCheck(page) {
  await page.evaluate(() => {
    if (document.visibilityState !== "visible") {
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    }
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

async function cardNames(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll(".cms-card__name")].map((n) => n.textContent),
  );
}

const NOW_12H = "2026-12-11T10:41:07+05:30";

test("6.6 update bar appears on visibility check; Refresh swaps atomically and keeps UI state", { timeout: 120000 }, async () => {
  const altBody = await readAltManifest("version-change");
  let mode = "primary";
  const site = await loadScenario("version-change", {
    nowIso: NOW_12H,
    manifestRoute: async (route) => {
      if (mode === "alt") {
        await route.fulfill({ status: 200, contentType: "application/json", body: altBody });
      } else {
        await route.continue();
      }
    },
  });
  try {
    const { page } = site;
    assert.equal(await page.locator(".cms-update-bar").isVisible(), false, "no bar on fresh load");

    // UI state to preserve: category staples (4 of 5 products).
    await page.locator(".cms-category").selectOption("staples");
    await page.waitForFunction(() => document.querySelectorAll(".cms-card").length === 4);
    assert.ok((await cardNames(page)).some((n) => n === "Turmeric Powder 200 g"));

    mode = "alt";
    await page.clock.fastForward(31 * 60 * 1000);
    await visibilityCheck(page);
    await page.waitForSelector(".cms-update-bar:not([hidden])", { timeout: 10000 });
    assert.equal(await page.locator(".cms-update-bar__text").textContent(), BANNER_TEXT);
    // No automatic swap: the old snapshot is still on screen.
    assert.ok((await cardNames(page)).some((n) => n === "Turmeric Powder 200 g"));
    assert.ok(!(await cardNames(page)).some((n) => n.includes("Large")));

    await page.locator(".cms-update-bar__button").click();
    await page.waitForFunction(
      () => [...document.querySelectorAll(".cms-card__name")].some((n) => n.textContent.includes("Large")),
      null,
      { timeout: 15000 },
    );
    const names = await cardNames(page);
    assert.ok(names.some((n) => n === "Turmeric Powder 200 g Large"), "swapped name visible");
    assert.equal(await page.locator(".cms-category").inputValue(), "staples", "category preserved");
    assert.equal(await page.locator(".cms-card").count(), 4, "filter still applied after swap");
    assert.equal(await page.locator(".cms-update-bar").isVisible(), false, "bar hidden after refresh");
    const ready = await page.evaluate(() =>
      window.__cmsEvents.filter((e) => e.type === "cms:ready").map((e) => e.detail),
    );
    assert.equal(ready.at(-1).reason, "refresh");
    assert.equal(ready.at(-1).datasetVersion, 2);
    // Price swapped too (45 -> 46) on the turmeric card.
    const turmericPrice = await page
      .locator(".cms-card", { hasText: "Large" })
      .locator(".cms-card__price")
      .textContent();
    assert.match(turmericPrice, /46/);
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await site.context.close();
    await site.server.close();
  }
});

test("6.6 failed refresh keeps the previous snapshot, list and search behaviour", { timeout: 120000 }, async () => {
  const altBody = await readAltManifest("version-change");
  const altCatalogPath = JSON.parse(altBody).files.catalog.path;
  let mode = "primary";
  const site = await loadScenario("version-change", {
    nowIso: NOW_12H,
    manifestRoute: async (route) => {
      if (mode === "alt") {
        await route.fulfill({ status: 200, contentType: "application/json", body: altBody });
      } else {
        await route.continue();
      }
    },
  });
  try {
    const { page } = site;
    await page.route(`**/data/${altCatalogPath}`, async (route) => {
      if (mode === "alt") await route.abort();
      else await route.continue();
    });
    const namesBefore = await cardNames(page);

    mode = "alt";
    const refreshed = await page.evaluate(() => window.__cmsHandle.refresh());
    assert.equal(refreshed, false);
    await page.waitForSelector(".cms-notice:not([hidden])", { timeout: 10000 });
    assert.equal(await page.locator(".cms-notice__text").textContent(), "Could not refresh the catalogue.");
    assert.deepEqual(await cardNames(page), namesBefore, "old list untouched (no mixed snapshot)");

    // Old index still searches old data: turmeric matches the old name.
    await page.locator(".cms-search").fill("turmeric");
    await page.clock.fastForward(300);
    await page.waitForFunction(() => document.querySelectorAll(".cms-card").length === 1, null, {
      timeout: 10000,
    });
    assert.deepEqual(await cardNames(page), ["Turmeric Powder 200 g"]);
    assert.ok(
      await page.evaluate(() =>
        window.__cmsEvents.some((e) => e.type === "cms:error" && e.detail.code === "E_REFRESH_FAILED"),
      ),
    );
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await site.context.close();
    await site.server.close();
  }
});

test("6.6 new manifest seen before its catalogue recovers through the 7.6 restart", { timeout: 120000 }, async () => {
  const altRaw = await readAltManifest("version-change");
  const altManifest = JSON.parse(altRaw);
  // First-seen v2 names a catalogue that does not exist yet (404); the
  // refetched manifest is v3 pointing at the real alt files.
  const raceManifest = {
    ...altManifest,
    datasetVersion: 2,
    files: { ...altManifest.files, catalog: { ...altManifest.files.catalog, path: "catalog.deadbeef.json" } },
  };
  const v3Manifest = { ...altManifest, datasetVersion: 3 };
  let mode = "primary";
  let raceManifestCalls = 0;
  const site = await loadScenario("version-change", {
    nowIso: NOW_12H,
    manifestRoute: async (route) => {
      if (mode !== "race") {
        await route.continue();
        return;
      }
      raceManifestCalls += 1;
      const body = raceManifestCalls === 1 ? JSON.stringify(raceManifest) : JSON.stringify(v3Manifest);
      await route.fulfill({ status: 200, contentType: "application/json", body });
    },
  });
  try {
    const { page } = site;
    mode = "race";
    const refreshed = await page.evaluate(() => window.__cmsHandle.refresh());
    assert.equal(refreshed, true, "refresh recovers via the single 7.6 restart");
    await page.waitForFunction(
      () => [...document.querySelectorAll(".cms-card__name")].some((n) => n.textContent.includes("Large")),
      null,
      { timeout: 15000 },
    );
    assert.equal(raceManifestCalls, 2, "manifest fetched, then refetched exactly once");
    const missingCatalog = site.tracked.requests.filter((u) => u.includes("catalog.deadbeef.json"));
    assert.equal(missingCatalog.length, 1, "the 404 catalogue is not retried");
    const ready = await page.evaluate(() =>
      window.__cmsEvents.filter((e) => e.type === "cms:ready").map((e) => e.detail),
    );
    assert.equal(ready.at(-1).datasetVersion, 3, "restarted with the refetched manifest, never mixed");
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await site.context.close();
    await site.server.close();
  }
});

test("6.6 manifest-only update on visibility check: freshness line only, no bar, no data refetch", { timeout: 120000 }, async () => {
  const altBody = await readAltManifest("manifest-only-update");
  let mode = "primary";
  const site = await loadScenario("manifest-only-update", {
    nowIso: "2026-12-12T10:41:07+05:30",
    manifestRoute: async (route) => {
      if (mode === "alt") {
        await route.fulfill({ status: 200, contentType: "application/json", body: altBody });
      } else {
        await route.continue();
      }
    },
  });
  try {
    const { page } = site;
    const lineBefore = await page.locator(".cms-freshness__line").textContent();
    assert.match(lineBefore, /^Last updated: 10 Dec 2026, 10:41 (am|pm)$/i);
    const namesBefore = await cardNames(page);
    const requestsBefore = site.tracked.requests.length;

    mode = "alt";
    await page.clock.fastForward(31 * 60 * 1000);
    await visibilityCheck(page);
    await page.waitForFunction(
      () => /11 Dec 2026/.test(document.querySelector(".cms-freshness__line")?.textContent || ""),
      null,
      { timeout: 10000 },
    );
    assert.equal(await page.locator(".cms-update-bar").isVisible(), false, "no update bar");
    const dataRequests = site.tracked.requests
      .slice(requestsBefore)
      .filter((u) => /\/(catalog|stock|taxonomy)\./.test(u));
    assert.deepEqual(dataRequests, [], "manifest-only update refetches no data file");
    assert.deepEqual(await cardNames(page), namesBefore, "list unchanged");
    assert.equal(await page.locator(".cms-freshness__banner").count(), 0);
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await site.context.close();
    await site.server.close();
  }
});
