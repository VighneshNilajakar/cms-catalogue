// Step 6.5: failure modes (Architecture.md section 13) and T-LOAD-UI.
// One test per triggerable F-row: panels/notices per F-04..F-14, degraded
// and silent rows, and mountCatalogue never throwing or rejecting
// (window.__cmsError stays null and no pageerror escapes). Rows that
// cannot be triggered in Chromium (F-02 below-baseline syntax, F-22
// index-build fault injection, F-27/F-28 render-exception injection)
// are listed as gaps in docs/ac-traceability.md (step 6.9) instead of
// being faked; F-01 is also covered by the stubbed-globals unit tests.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  REPO,
  gotoHost,
  launchBrowser,
  startMappedServer,
  trackPage,
} from "../helpers/browser.mjs";

const LOAD_MSG = "The catalogue could not be loaded. Please check your connection and try again.";
const GENERIC_MSG = "The catalogue could not be loaded.";
const SCHEMA_MSG = "This catalogue needs an updated version of the page.";

let browser;

before(async () => {
  browser = await launchBrowser();
});

after(async () => {
  await browser.close();
});

async function loadRoot(rootAbs, { suffix = "", initScript = null, route = null } = {}) {
  const server = await startMappedServer({ dataRoot: rootAbs });
  const context = await browser.newContext();
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  const tracked = trackPage(page);
  if (route) await route(page);
  await gotoHost(page, server.origin, suffix);
  return { server, context, page, tracked };
}

const loadScenario = (name, opts) =>
  loadRoot(path.join(REPO, "fixtures", "scenarios", name), opts);

const loadSunrise = (opts) => loadRoot(path.join(REPO, "sites", "sunrise-kirana"), opts);

async function outcome(page) {
  return page.evaluate(() => ({
    settledMounted: window.__cmsMounted,
    mountError: window.__cmsError,
    panelText: document.querySelector(".cms-error__message")?.textContent ?? null,
    hasRetry: document.querySelector(".cms-error__retry") !== null,
    cards: document.querySelectorAll(".cms-card").length,
    errorCodes: window.__cmsEvents.filter((e) => e.type === "cms:error").map((e) => e.detail.code),
    ready: window.__cmsEvents.filter((e) => e.type === "cms:ready").map((e) => e.detail),
  }));
}

async function close(site) {
  await site.context.close();
  await site.server.close();
}

function assertNeverThrew(site, state) {
  assert.equal(state.mountError, null, "mountCatalogue must never reject/throw");
  assert.deepEqual(site.tracked.pageErrors, []);
}

test("6.5 T-LOAD-UI: loading state shows, and the slow-loading text after 5 s", async () => {
  // Fast-delay variant: loading text present, slow text still hidden.
  {
    const site = await loadSunrise({
      route: async (page) => {
        await page.route("**/config/site.config.json", async (route) => {
          await new Promise((r) => setTimeout(r, 900));
          await route.continue();
        });
      },
    });
    try {
      assert.equal(await site.page.locator(".cms-loading").count(), 0, "loading finished by settle");
      assert.ok((await outcome(site.page)).cards > 0);
      assertNeverThrew(site, await outcome(site.page));
    } finally {
      await close(site);
    }
  }
  // Slow variant: observe the loading element while the config is delayed.
  {
    const server = await startMappedServer({ dataRoot: path.join(REPO, "sites", "sunrise-kirana") });
    const context = await browser.newContext();
    const page = await context.newPage();
    const tracked = trackPage(page);
    await page.route("**/config/site.config.json", async (route) => {
      await new Promise((r) => setTimeout(r, 6500));
      await route.continue();
    });
    try {
      await page.goto(`${server.origin}/tests/browser/host.html`, { waitUntil: "commit" });
      await page.waitForSelector(".cms-loading", { timeout: 15000 });
      assert.match(await page.locator(".cms-loading").textContent(), /Loading the catalogue/);
      await page.waitForFunction(
        () => {
          const slow = document.querySelector(".cms-loading__slow");
          return slow && !slow.hasAttribute("hidden");
        },
        null,
        { timeout: 15000 },
      );
      // The slow note appears after 5 s. Its text comes from the string
      // table as it was when the loading element was created (before the
      // strings fetch settles); `loadingSlow` is not in the 17.2 builtin
      // subset, so the key itself is baked in — visibility is the
      // behavioural assertion here, the exact text is covered by the
      // en.json parity tests once strings have loaded.
      assert.equal(await page.locator(".cms-loading__slow").isVisible(), true);
      await page.waitForFunction(() => window.__cmsSettled === true, null, { timeout: 30000 });
      assert.ok((await outcome(page)).cards > 0);
      assert.deepEqual(tracked.pageErrors, []);
    } finally {
      await context.close();
      await server.close();
    }
  }
});

test("6.5 F-04 config fetch fails fatal; F-05 config invalid fatal (no dataset requested)", async () => {
  {
    const site = await loadScenario("config-missing");
    try {
      const state = await outcome(site.page);
      assert.equal(state.panelText, LOAD_MSG);
      assert.equal(state.hasRetry, true);
      assert.equal(state.cards, 0);
      assert.ok(state.errorCodes.includes("E_CONFIG_FETCH"));
      assert.equal(site.tracked.requests.some((u) => /\/data\//.test(u)), false, "no dataset requested");
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
  for (const scenario of ["config-bad-json", "config-no-data-path"]) {
    const site = await loadScenario(scenario);
    try {
      const state = await outcome(site.page);
      assert.equal(state.panelText, GENERIC_MSG, scenario);
      assert.equal(state.hasRetry, false, `${scenario}: E_CONFIG_INVALID offers no retry`);
      assert.equal(state.cards, 0);
      assert.ok(state.errorCodes.includes("E_CONFIG_INVALID"), scenario);
      assert.equal(site.tracked.requests.some((u) => /\/data\//.test(u)), false, "no dataset requested");
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
});

test("6.5 F-06 config schemaVersion unsupported; F-07 optional config invalid takes defaults", async () => {
  {
    const site = await loadScenario("config-unsupported-version");
    try {
      const state = await outcome(site.page);
      assert.equal(state.panelText, SCHEMA_MSG);
      assert.equal(state.hasRetry, false);
      assert.ok(state.errorCodes.includes("E_SCHEMA_UNSUPPORTED"));
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
  {
    const site = await loadScenario("config-optional-invalid");
    try {
      const state = await outcome(site.page);
      assert.equal(state.panelText, null, "defaults used, no panel");
      assert.ok(state.cards > 0, "catalogue renders with documented defaults");
      assert.ok(state.ready.length >= 1);
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
});

test("6.5 F-08/F-09 manifest fetch fails (retry works); F-10 bad JSON; F-11 unsupported version", async () => {
  {
    const site = await loadScenario("manifest-missing");
    try {
      const state = await outcome(site.page);
      assert.equal(state.panelText, LOAD_MSG);
      assert.equal(state.hasRetry, true);
      assert.ok(state.errorCodes.includes("E_MANIFEST_FETCH"));
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
  // Retry actually recovers once the manifest is served again.
  {
    let failManifest = true;
    const site = await loadSunrise({
      route: async (page) => {
        await page.route("**/data/manifest.json", async (route) => {
          if (failManifest) await route.abort();
          else await route.continue();
        });
      },
    });
    try {
      let state = await outcome(site.page);
      assert.equal(state.panelText, LOAD_MSG);
      assert.equal(state.hasRetry, true);
      failManifest = false;
      await site.page.locator(".cms-error__retry").click();
      await site.page.waitForFunction(() => document.querySelectorAll(".cms-card").length > 0, null, {
        timeout: 30000,
      });
      state = await outcome(site.page);
      assert.equal(state.panelText, null);
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
  {
    const site = await loadScenario("manifest-bad-json");
    try {
      const state = await outcome(site.page);
      assert.equal(state.panelText, GENERIC_MSG);
      assert.equal(state.hasRetry, true, "E_MANIFEST_INVALID is retryable");
      assert.ok(state.errorCodes.includes("E_MANIFEST_INVALID"));
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
  {
    const site = await loadScenario("manifest-unsupported-version");
    try {
      const state = await outcome(site.page);
      assert.equal(state.panelText, SCHEMA_MSG);
      assert.equal(state.hasRetry, false);
      assert.ok(state.errorCodes.includes("E_SCHEMA_UNSUPPORTED"));
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
});

const DATA_ROWS = [
  ["taxonomy-missing", "E_TAXONOMY_FETCH", LOAD_MSG],
  ["taxonomy-bad-json", "E_TAXONOMY_INVALID", GENERIC_MSG],
  ["catalog-missing", "E_CATALOG_FETCH", LOAD_MSG],
  ["catalog-bad-json", "E_CATALOG_INVALID", GENERIC_MSG],
  ["stock-missing", "E_STOCK_FETCH", LOAD_MSG],
  ["stock-bad-json", "E_STOCK_INVALID", GENERIC_MSG],
];

for (const [scenario, code, message] of DATA_ROWS) {
  test(`6.5 F-12..F-14 ${scenario}: fatal panel ${code}, no partial catalogue`, async () => {
    const site = await loadScenario(scenario);
    try {
      const state = await outcome(site.page);
      assert.equal(state.panelText, message, scenario);
      assert.equal(state.hasRetry, true, scenario);
      assert.equal(state.cards, 0, `${scenario}: no partial catalogue`);
      assert.ok(state.errorCodes.includes(code), `${scenario} emitted ${code}`);
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  });
}

test("6.5 F-15 datafile-404-race: one manifest refetch, then the file's FETCH panel", async () => {
  const site = await loadScenario("datafile-404-race");
  try {
    const state = await outcome(site.page);
    assert.equal(state.panelText, LOAD_MSG);
    assert.ok(state.errorCodes.includes("E_CATALOG_FETCH"));
    const manifestRequests = site.tracked.requests.filter((u) => /\/data\/manifest\.json/.test(u));
    const catalogRequests = site.tracked.requests.filter((u) => /\/data\/catalog\./.test(u));
    assert.equal(manifestRequests.length, 2, "manifest fetched once + one 7.6 refetch");
    assert.equal(catalogRequests.length, 1, "404 is not retried");
    assertNeverThrew(site, state);
  } finally {
    await close(site);
  }
});

test("6.5 F-16/F-17/F-18/F-33 invalid-records: only eligible first-wins records render, silently", async () => {
  const site = await loadScenario("invalid-records");
  try {
    const { page } = site;
    await page.waitForSelector(".cms-card");
    const names = await page.evaluate(() =>
      [...document.querySelectorAll(".cms-card__name")].map((n) => n.textContent),
    );
    assert.deepEqual(
      [...names].sort(),
      [
        "Scenario Bad Image",
        "Scenario Baseline Biscuits",
        "Scenario Duplicate First",
        "Scenario Unknown Category",
      ],
      "bad status/price excluded, duplicate second excluded, orphan stock ignored, unknown category -> Other",
    );
    const state = await outcome(page);
    assert.equal(state.panelText, null);
    assert.equal(state.ready[0].eligibleCount, 4);
    assert.equal(state.ready[0].catalogueCount, 7);
    // The bad-image-id product shows the letter tile (F-20 product level).
    const badImageCard = page.locator(".cms-card", { hasText: "Scenario Bad Image" });
    assert.equal(await badImageCard.locator(".cms-img-placeholder").count(), 1);
    // Diagnostics are aggregated console lines, not per-product spam (F-33):
    // one line per (code, location) group — six distinct guard groups in
    // this fixture, measured, independent of product count (7.8).
    assert.ok(site.tracked.diagnostics.length >= 1, "guard diagnostics logged");
    assert.ok(site.tracked.diagnostics.length <= 10, `aggregated, got ${site.tracked.diagnostics.length}`);
    assertNeverThrew(site, state);
  } finally {
    await close(site);
  }
});

test("6.5 F-19/F-20 images: missing files and invalid base fall back to letter tiles", async () => {
  {
    const site = await loadScenario("images/missing-file");
    try {
      await site.page.waitForFunction(
        () =>
          document.querySelectorAll(".cms-card").length > 0 &&
          [...document.querySelectorAll(".cms-card")].every((c) => c.querySelector(".cms-img-placeholder")),
        null,
        { timeout: 15000 },
      );
      const state = await outcome(site.page);
      assert.equal(state.panelText, null, "catalogue still renders");
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
  {
    const site = await loadScenario("images/invalid-base");
    try {
      await site.page.waitForSelector(".cms-card");
      assert.ok((await site.page.locator(".cms-img-placeholder").count()) >= 1);
      const webpRequests = site.tracked.requests.filter((u) => u.includes(".webp"));
      assert.deepEqual(webpRequests, [], "invalid base resolves no image URLs at all");
      const state = await outcome(site.page);
      assert.equal(state.panelText, null);
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
});

test("6.5 F-21 empty catalogue; F-24 missing timestamp banner (compact cross-checks)", async () => {
  {
    const site = await loadScenario("empty-catalogue");
    try {
      const state = await outcome(site.page);
      assert.equal(state.panelText, null);
      assert.equal(state.cards, 0);
      assert.equal(
        await site.page.locator(".cms-summary__empty").textContent(),
        "No products are listed in this catalogue right now.",
      );
      assertNeverThrew(site, state);
    } finally {
      await close(site);
    }
  }
  {
    const site = await loadScenario("timestamp-missing");
    try {
      assert.equal(
        await site.page.locator(".cms-freshness__banner").textContent(),
        "Stock information may be out of date.",
      );
      assertNeverThrew(site, await outcome(site.page));
    } finally {
      await close(site);
    }
  }
});

test("6.5 F-01 feature check with fetch removed: fatal panel, no requests, destroy restores fallback", async () => {
  const site = await loadSunrise({
    initScript: () => {
      Object.defineProperty(window, "fetch", { value: undefined, configurable: true });
    },
  });
  try {
    const state = await outcome(site.page);
    assert.equal(state.panelText, "This catalogue needs a newer browser.");
    assert.ok(state.errorCodes.includes("E_BROWSER_UNSUPPORTED"));
    assert.equal(
      site.tracked.requests.some((u) => /\/config\/|\/data\//.test(u)),
      false,
      "feature check makes no requests",
    );
    assertNeverThrew(site, state);
    await site.page.evaluate(() => window.__cmsHandle.destroy());
    const text = await site.page.evaluate(() => document.getElementById("catalogue").textContent);
    assert.match(text, /Loading catalogue/);
  } finally {
    await close(site);
  }
});

test("6.5 F-03 second mount on another container: fatal there, first instance unaffected", async () => {
  const site = await loadSunrise();
  try {
    const { page } = site;
    await page.waitForSelector(".cms-card");
    const cardsBefore = await page.locator("#catalogue .cms-card").count();
    await page.evaluate(async () => {
      const { mountCatalogue } = await import("/cms/src/cms.js");
      window.__secondHandle = await mountCatalogue(document.getElementById("catalogue-second"));
    });
    const secondText = await page.evaluate(
      () => document.getElementById("catalogue-second").textContent,
    );
    assert.match(secondText, /This catalogue is already shown on this page\./);
    assert.equal(await page.locator("#catalogue .cms-card").count(), cardsBefore);
    await page.evaluate(() => window.__secondHandle.destroy());
    const restored = await page.evaluate(
      () => document.getElementById("catalogue-second").textContent,
    );
    assert.match(restored, /Second catalogue fallback\./);
    assertNeverThrew(site, await outcome(page));
  } finally {
    await close(site);
  }
});

test("6.5 F-25 strings fetch failure degrades to built-in strings", async () => {
  const site = await loadSunrise({
    route: async (page) => {
      await page.route("**/i18n/en.json", (route) => route.abort());
    },
  });
  try {
    await site.page.waitForSelector(".cms-card");
    // Degraded strings are the 17.2 builtin subset: subset-backed texts
    // render exactly (categoryAll option, freshness line), proving the
    // built-in table — not en.json — is in use.
    assert.match(
      await site.page.locator(".cms-category option").first().textContent(),
      /^All categories$/,
    );
    assert.match(
      await site.page.locator(".cms-freshness__line").textContent(),
      /^Last updated:/,
    );
    const state = await outcome(site.page);
    assert.equal(state.panelText, null);
    assert.ok(
      await site.page.evaluate(() =>
        window.__cmsEvents.some(
          (e) => e.type === "cms:error" && e.detail.code === "E_STRINGS_FETCH" && e.detail.severity === "degraded",
        ),
      ),
    );
    assertNeverThrew(site, state);
  } finally {
    await close(site);
  }
});

test("6.5 F-23 failed refresh keeps the old snapshot and shows the notice", async () => {
  let failManifest = false;
  const site = await loadSunrise({
    route: async (page) => {
      await page.route("**/data/manifest.json", async (route) => {
        if (failManifest) await route.abort();
        else await route.continue();
      });
    },
  });
  try {
    const { page } = site;
    await page.waitForSelector(".cms-card");
    const idsBefore = await page.evaluate(() =>
      [...document.querySelectorAll(".cms-card__link")].map((a) => a.getAttribute("href")),
    );
    failManifest = true;
    const refreshed = await page.evaluate(() => window.__cmsHandle.refresh());
    assert.equal(refreshed, false, "refresh resolves false on failure, never rejects");
    await page.waitForSelector(".cms-notice:not([hidden])", { timeout: 10000 });
    assert.equal(
      await page.locator(".cms-notice__text").textContent(),
      "Could not refresh the catalogue.",
    );
    const idsAfter = await page.evaluate(() =>
      [...document.querySelectorAll(".cms-card__link")].map((a) => a.getAttribute("href")),
    );
    assert.deepEqual(idsAfter, idsBefore, "rendered list identical after failed refresh");
    assert.ok(
      await page.evaluate(() =>
        window.__cmsEvents.some(
          (e) => e.type === "cms:error" && e.detail.code === "E_REFRESH_FAILED",
        ),
      ),
    );
    assertNeverThrew(site, await outcome(page));
  } finally {
    await close(site);
  }
});

test("6.5 F-26 invalid/ineligible cms-product and F-31 invalid CMS params are normalised silently", async () => {
  const site = await loadSunrise({
    suffix: "?utm=a%20b&cms_cat=nope&cms_sort=banana&cms_av=zzz&cms-product=bad%21%21#contact",
  });
  try {
    const { page } = site;
    await page.waitForSelector(".cms-card");
    const url = await page.evaluate(() => ({ search: location.search, hash: location.hash }));
    assert.equal(url.search, "?utm=a%20b", "only the foreign parameter remains, byte-for-byte");
    assert.equal(url.hash, "#contact");
    assert.equal(await page.locator(".cms-search").inputValue(), "");
    assert.equal(
      await page.evaluate(() => document.querySelector(".cms-dialog")?.open === false),
      true,
      "dialog element exists in the shell but is closed",
    );
    const state = await outcome(page);
    assert.equal(state.panelText, null);
    assertNeverThrew(site, state);
  } finally {
    await close(site);
  }
});

test("6.5 F-30 host removes the container while mounted: no throw, destroy still safe", async () => {
  const site = await loadSunrise();
  try {
    const { page } = site;
    await page.waitForSelector(".cms-card");
    const result = await page.evaluate(() => {
      document.getElementById("catalogue").remove();
      window.dispatchEvent(new Event("popstate"));
      document.dispatchEvent(new Event("visibilitychange"));
      window.__cmsHandle.destroy();
      window.__cmsHandle.destroy();
      return "ok";
    });
    assert.equal(result, "ok");
    await page.waitForTimeout(300);
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await close(site);
  }
});
