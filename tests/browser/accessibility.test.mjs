// Step 6.7: T-A11Y (Architecture.md 12.8, 14.4) — keyboard-only
// operation of all controls and the dialog, focus order and trap,
// aria attributes, visible focus indicator, and contrast >= 4.5:1 for
// both shipped themes through tools/lib/contrast.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  REPO,
  gotoHost,
  launchBrowser,
  startMappedServer,
  startSiteServer,
  trackPage,
} from "../helpers/browser.mjs";
import { contrastRatio } from "../../tools/lib/contrast.mjs";
import { expectedIds, loadExpectationSnapshot } from "../helpers/expectation.mjs";
import { waitForCardIds } from "../helpers/browser.mjs";

const SUNRISE = path.join(REPO, "sites", "sunrise-kirana");

let browser;
let server;

before(async () => {
  server = await startMappedServer({ dataRoot: SUNRISE });
  browser = await launchBrowser();
});

after(async () => {
  await browser.close();
  await server.close();
});

async function freshHostPage() {
  const context = await browser.newContext();
  const page = await context.newPage();
  const tracked = trackPage(page);
  await gotoHost(page, server.origin);
  await page.waitForSelector(".cms-card");
  return { context, page, tracked };
}

function focusProbe(page, selectors) {
  return page.evaluate((sels) => {
    const a = document.activeElement;
    if (!a || a === document.body) return { desc: "BODY", matched: null };
    const matched = sels.find((s) => a.matches(s)) ?? null;
    const desc = a.tagName.toLowerCase() + (a.className ? `.${String(a.className).trim().split(/\s+/).join(".")}` : "");
    return { desc, matched };
  }, selectors);
}

async function tabTo(page, selector, maxTabs = 90) {
  for (let i = 0; i < maxTabs; i++) {
    const probe = await focusProbe(page, [selector]);
    if (probe.matched) return probe.desc;
    await page.keyboard.press("Tab");
  }
  throw new Error(`tabTo(${selector}) not reached in ${maxTabs} tabs`);
}

async function selectViaKeyboard(page, selectSelector) {
  // ArrowDown on a focused native select opens the popup and highlights
  // the next option (value property already moves, but no change event
  // fires until commit); Enter commits. On a closed select Enter is a
  // no-op, so pressing it unconditionally is safe for both paths.
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
}

test("6.7 T-A11Y keyboard-only run: focus order, all controls, dialog trap and return", async () => {
  const snapshot = await loadExpectationSnapshot(SUNRISE);
  const { context, page, tracked } = await freshHostPage();
  try {
    // Focus order from the top of the page follows DOM/visual order
    // (12.8): skip link -> host button -> search -> category -> chips ->
    // sort -> first card link.
    const expectedStops = [
      'a[href="#contact"]',
      ".host-test-btn",
      ".cms-search",
      ".cms-category",
      ".cms-chip--in",
      ".cms-chip--low",
      ".cms-chip--avail",
      ".cms-sort",
      ".cms-card__link",
    ];
    for (const selector of expectedStops) {
      await page.keyboard.press("Tab");
      const probe = await focusProbe(page, [selector]);
      assert.equal(probe.matched, selector, `expected focus on ${selector}, got ${probe.desc}`);
    }

    // Show more by keyboard.
    await tabTo(page, ".cms-more__button");
    assert.equal(await page.locator(".cms-card").count(), 24);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelectorAll(".cms-card").length === 48);

    // Search by keyboard (typing + clear), wrapping around the tab order.
    await tabTo(page, ".cms-search");
    await page.keyboard.type("turmeric");
    await page.waitForFunction(() => document.querySelectorAll(".cms-card").length === 1, null, {
      timeout: 10000,
    });
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Backspace");
    await page.waitForFunction(() => document.querySelectorAll(".cms-card").length === 24, null, {
      timeout: 10000,
    });

    // Category by keyboard (ArrowDown from "All categories" -> staples).
    await tabTo(page, ".cms-category");
    await selectViaKeyboard(page, ".cms-category");
    assert.equal(await page.locator(".cms-category").inputValue(), "staples");
    const staples = expectedIds(snapshot, { cat: "staples" }, { defaultSort: "name", locale: "en-IN" });
    await waitForCardIds(page, staples.ids.slice(0, 24));

    // Availability chip by keyboard (Space activates the button):
    // staples with In Stock toggled off leaves low+avail only.
    await tabTo(page, ".cms-chip--in");
    await page.keyboard.press("Space");
    const staplesNoIn = expectedIds(
      snapshot,
      { cat: "staples", av: new Set(["low", "avail"]) },
      { defaultSort: "name", locale: "en-IN" },
    );
    await waitForCardIds(page, staplesNoIn.ids.slice(0, 24));
    assert.equal(await page.locator(".cms-chip--in").getAttribute("aria-pressed"), "false");

    // Sort by keyboard.
    await tabTo(page, ".cms-sort");
    await selectViaKeyboard(page, ".cms-sort");
    assert.equal(await page.locator(".cms-sort").inputValue(), "price_asc");

    // Visible focus indicator on a focused control (:focus outline).
    const outline = await page.evaluate(() => {
      const el = document.querySelector(".cms-sort");
      const cs = getComputedStyle(el);
      return cs.outlineWidth;
    });
    assert.equal(outline, "2px");

    // Card link by keyboard Enter opens the dialog; trap holds; Esc
    // closes and focus returns to the card link.
    await tabTo(page, ".cms-card__link");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector(".cms-dialog")?.open === true);
    let probe = await focusProbe(page, ["#cms-dialog-title"]);
    assert.equal(probe.matched, "#cms-dialog-title", "focus lands on the dialog heading");
    const background = [".cms-search", ".cms-card__link", ".cms-category", ".cms-sort", ".cms-chip"];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Tab");
      probe = await focusProbe(page, background);
      assert.equal(probe.matched, null, `Tab ${i + 1} reached a background control`);
    }
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector(".cms-dialog")?.open === false);
    probe = await focusProbe(page, [".cms-card__link"]);
    assert.equal(probe.matched, ".cms-card__link", "focus returns to the opening card link");
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
  }
});

test("6.7 T-A11Y aria attributes: labels, pressed chips, live regions, dialog labelling", async () => {
  const { context, page, tracked } = await freshHostPage();
  try {
    const aria = await page.evaluate(() => {
      const labelled = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const labels = el.labels ? [...el.labels].map((l) => l.textContent.trim()) : [];
        return labels;
      };
      const chipsWrap = document.querySelector(".cms-chips");
      const dialog = document.querySelector(".cms-dialog");
      return {
        searchLabels: labelled(".cms-search"),
        categoryLabels: labelled(".cms-category"),
        sortLabels: labelled(".cms-sort"),
        chipsGroup: {
          role: chipsWrap.getAttribute("role"),
          label: chipsWrap.getAttribute("aria-label"),
        },
        chipPressed: [...document.querySelectorAll(".cms-chip")].map((c) => c.getAttribute("aria-pressed")),
        summaryLive: document.querySelector(".cms-summary").getAttribute("aria-live"),
        freshnessRole: document.querySelector(".cms-freshness").getAttribute("role"),
        noticeRole: document.querySelector(".cms-notice").getAttribute("role"),
        noticeLive: document.querySelector(".cms-notice").getAttribute("aria-live"),
        dialogLabelledBy: dialog.getAttribute("aria-labelledby"),
        cardLinksAreAnchors: [...document.querySelectorAll(".cms-card__link")].every(
          (a) => a.tagName === "A" && a.getAttribute("href").includes("cms-product="),
        ),
        selectsAreNative: document.querySelector(".cms-category").tagName === "SELECT" && document.querySelector(".cms-sort").tagName === "SELECT",
      };
    });
    assert.deepEqual(aria.searchLabels, ["Search products"]);
    // Select labels wrap the control (and therefore its options):
    // association plus the label-word prefix is the assertion.
    assert.equal(aria.categoryLabels.length, 1);
    assert.ok(aria.categoryLabels[0].startsWith("Category"));
    assert.equal(aria.sortLabels.length, 1);
    assert.ok(aria.sortLabels[0].startsWith("Sort by"));
    assert.equal(aria.chipsGroup.role, "group");
    assert.match(aria.chipsGroup.label, /Availability/);
    assert.deepEqual(aria.chipPressed, ["true", "true", "true"]);
    assert.equal(aria.summaryLive, "polite");
    assert.equal(aria.freshnessRole, "status");
    assert.equal(aria.noticeRole, "status");
    assert.equal(aria.noticeLive, "polite");
    assert.equal(aria.cardLinksAreAnchors, true);
    assert.equal(aria.selectsAreNative, true);

    // Dialog aria-labelledby points at the name heading (12.8 / 5.9).
    await page.locator(".cms-card__link").first().click();
    await page.waitForFunction(() => document.querySelector(".cms-dialog")?.open === true);
    const dialogAria = await page.evaluate(() => {
      const d = document.querySelector(".cms-dialog");
      const title = document.getElementById(d.getAttribute("aria-labelledby"));
      return { pointsAtTitle: title ? title.textContent : null, titleText: document.querySelector(".cms-dialog__title")?.textContent };
    });
    assert.ok(dialogAria.pointsAtTitle);
    assert.equal(dialogAria.pointsAtTitle, dialogAria.titleText);
    await page.keyboard.press("Escape");
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
  }

  // Error panel advertises role=alert (config-missing scenario).
  const badServer = await startMappedServer({
    dataRoot: path.join(REPO, "fixtures", "scenarios", "config-missing"),
  });
  const badContext = await browser.newContext();
  const badPage = await badContext.newPage();
  try {
    await gotoHost(badPage, badServer.origin);
    const role = await badPage.evaluate(() => document.querySelector(".cms-error")?.getAttribute("role"));
    assert.equal(role, "alert");
  } finally {
    await badContext.close();
    await badServer.close();
  }
});

test("6.7 T-A11Y contrast: both shipped themes pass 4.5:1 on every text pair", async () => {
  const sites = ["sunrise-kirana", "shree-stationery"];
  for (const site of sites) {
    const cfg = JSON.parse(
      await readFile(path.join(REPO, "sites", site, "config", "site.config.json"), "utf8"),
    );
    const t = cfg.ui.theme;
    // Text-bearing pairs from cms.css: text/muted on bg and surface,
    // white on primary buttons, primary focus outline on bg (non-text
    // pair held to the same 4.5 here; WCAG non-text needs 3:1).
    const pairs = [
      ["text on bg", t.text, t.bg],
      ["text on surface", t.text, t.surface],
      ["muted on bg", t.muted, t.bg],
      ["muted on surface", t.muted, t.surface],
      ["white on primary (buttons)", "#ffffff", t.primary],
      ["primary on bg (focus outline)", t.primary, t.bg],
    ];
    for (const [name, fg, bg] of pairs) {
      const ratio = contrastRatio(fg, bg);
      assert.ok(ratio >= 4.5, `${site} ${name}: ${ratio.toFixed(2)}:1 < 4.5:1`);
    }
  }

  // Cross-check in the rendered page: computed colours of a card name
  // (text) on the catalogue background reach 4.5:1 after theme vars apply.
  for (const site of sites) {
    const siteServer = await startSiteServer(path.join(REPO, "sites", site));
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.goto(`${siteServer.origin}/`, { waitUntil: "networkidle" });
      await page.waitForSelector(".cms-card");
      const rgb = await page.evaluate(() => {
        const name = document.querySelector(".cms-card__name");
        const root = document.querySelector(".cms-root");
        return {
          fg: getComputedStyle(name).color,
          bg: getComputedStyle(root).backgroundColor,
        };
      });
      const toHex = (s) => {
        const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(s);
        assert.ok(m, `rgb colour expected, got ${s}`);
        return "#" + m.slice(1).map((n) => Number(n).toString(16).padStart(2, "0")).join("");
      };
      assert.ok(contrastRatio(toHex(rgb.fg), toHex(rgb.bg)) >= 4.5, `${site} rendered text contrast`);
    } finally {
      await context.close();
      await siteServer.close();
    }
  }
});
