// Step 6.4: T-FRESH-UI (Architecture.md 9.7, 14.4). Playwright clock
// control drives Date.now for every deterministic 9.7 row; the named
// scenarios (fresh, stale, exactly-36h, 36h-plus-1min, timestamp-*,
// manifest-only-update) ship the fixed 9.7 instant, so the clock is
// what distinguishes them (14.8: "tests inject the clock").
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  REPO,
  launchBrowser,
  startMappedServer,
  trackPage,
} from "../helpers/browser.mjs";

const BANNER = "Stock information may be out of date.";

let browser;

before(async () => {
  browser = await launchBrowser();
});

after(async () => {
  await browser.close();
});

async function loadScenario(scenario, nowIso) {
  const server = await startMappedServer({
    dataRoot: path.join(REPO, "fixtures", "scenarios", scenario),
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const tracked = trackPage(page);
  if (nowIso) {
    // pauseAt freezes Date.now at the exact instant — the exactly-36h
    // boundary row needs that precision (install/resume let real elapsed
    // mount time push past the threshold; measured +629 ms). Loading is
    // fetch/microtask-driven, so frozen page timers do not stall it, and
    // the waits below are driver-side (waitForSelector), not page polls.
    await page.clock.pauseAt(new Date(nowIso));
  }
  await page.goto(`${server.origin}/tests/browser/host.html`, { waitUntil: "networkidle" });
  await page.waitForSelector(".cms-card", { timeout: 30000 });
  return { server, context, page, tracked };
}

async function freshness(page) {
  return page.evaluate(() => ({
    banner: document.querySelector(".cms-freshness__banner")?.textContent ?? null,
    line: document.querySelector(".cms-freshness__line")?.textContent ?? null,
  }));
}

const ROWS = [
  // [label, scenario, now (IST wall-clock in +05:30), banner?, linePattern]
  ["-3 min within tolerance is fresh (age clamped)", "fresh", "2026-12-10T22:38:07+05:30", false],
  ["12 h is fresh with the 9.7 line", "fresh", "2026-12-11T10:41:07+05:30", false],
  ["exactly 36 h is fresh (no banner)", "exactly-36h", "2026-12-12T10:41:07+05:30", false],
  ["36 h + 1 s is stale (banner)", "36h-plus-1min", "2026-12-12T10:41:08+05:30", true],
  ["approx 82 h is stale (banner + line)", "stale", "2026-12-14T09:00:00+05:30", true],
  ["-11 min 7 s is future (line, no banner)", "timestamp-future", "2026-12-10T22:30:00+05:30", false],
];

for (const [label, scenario, nowIso, expectBanner] of ROWS) {
  test(`6.4 T-FRESH-UI 9.7 row: ${label}`, async () => {
    const site = await loadScenario(scenario, nowIso);
    try {
      const { banner, line } = await freshness(site.page);
      if (expectBanner) {
        assert.equal(banner, BANNER);
      } else {
        assert.equal(banner, null, "no banner expected in this row");
      }
      assert.match(line, /^Last updated: 10 Dec 2026, 10:41 (am|pm)$/i);
      assert.deepEqual(site.tracked.pageErrors, []);
    } finally {
      await site.context.close();
      await site.server.close();
    }
  });
}

test("6.4 T-FRESH-UI: timestamp-missing and timestamp-invalid show the banner with unknown line", async () => {
  for (const scenario of ["timestamp-missing", "timestamp-invalid"]) {
    const site = await loadScenario(scenario, "2026-12-11T10:41:07+05:30");
    try {
      const { banner, line } = await freshness(site.page);
      assert.equal(banner, BANNER, `${scenario} must show the banner`);
      assert.equal(line, "Last updated: unknown");
      assert.deepEqual(site.tracked.pageErrors, []);
    } finally {
      await site.context.close();
      await site.server.close();
    }
  }
});

test("6.4 T-FRESH-UI: stale banner also appears inside the product dialog (5.9)", async () => {
  const site = await loadScenario("stale", "2026-12-14T09:00:00+05:30");
  try {
    await site.page.locator(".cms-card__link").first().click();
    await site.page.waitForFunction(() => document.querySelector(".cms-dialog")?.open === true);
    const dialogBanner = await site.page.locator(".cms-dialog__banner").textContent();
    assert.equal(dialogBanner, BANNER);
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await site.context.close();
    await site.server.close();
  }
});

test("6.4 T-FRESH-UI: manifest-only-update scenario loads fresh under the 12 h clock", async () => {
  const site = await loadScenario("manifest-only-update", "2026-12-11T10:41:07+05:30");
  try {
    const { banner, line } = await freshness(site.page);
    assert.equal(banner, null);
    assert.match(line, /^Last updated: 10 Dec 2026, 10:41 (am|pm)$/i);
    assert.equal(await site.page.locator(".cms-update-bar").isVisible(), false);
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await site.context.close();
    await site.server.close();
  }
});
