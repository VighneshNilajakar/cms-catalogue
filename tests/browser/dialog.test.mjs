// Step 6.2: T-DIALOG in a real browser (Architecture.md 5.9, 12.8):
// open, close by button / Esc / backdrop, focus placement and return,
// scroll lock, and the fallback path with showModal removed.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  REPO,
  launchBrowser,
  startSiteServer,
  trackPage,
  waitForCards,
} from "../helpers/browser.mjs";

const SUNRISE = path.join(REPO, "sites", "sunrise-kirana");

async function setup(browser, { fallback = false } = {}) {
  const server = await startSiteServer(SUNRISE);
  const context = await browser.newContext();
  if (fallback) {
    await context.addInitScript(() => {
      Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
        value: undefined,
        configurable: true,
      });
    });
  }
  const page = await context.newPage();
  const tracked = trackPage(page);
  await page.goto(`${server.origin}/`, { waitUntil: "networkidle" });
  await waitForCards(page);
  await page.locator(".cms-search").fill("turmeric");
  await page.waitForFunction(() => document.querySelectorAll(".cms-card").length === 1);
  return { server, context, page, tracked };
}

async function openDialog(page) {
  await page.locator(".cms-card__link").click();
  await page.waitForFunction(() => {
    const d = document.querySelector(".cms-dialog");
    if (!d) return false;
    if (d.tagName === "DIALOG") return d.open === true;
    return d.offsetParent !== null || getComputedStyle(d).display !== "none";
  });
}

async function dialogState(page) {
  return page.evaluate(() => {
    const dialog = document.querySelector(".cms-dialog");
    const title = document.getElementById("cms-dialog-title");
    return {
      exists: dialog !== null,
      tag: dialog ? dialog.tagName : null,
      open: dialog ? (dialog.tagName === "DIALOG" ? dialog.open : dialog.offsetParent !== null) : false,
      fallback: dialog ? dialog.classList.contains("cms-dialog--fallback") : false,
      labelledBy: dialog ? dialog.getAttribute("aria-labelledby") : null,
      titleId: title ? title.id : null,
      titleText: title ? title.textContent : null,
      focusedId: document.activeElement ? document.activeElement.id : null,
      focusedClass: document.activeElement ? document.activeElement.className : null,
      scrollLocked: document.documentElement.classList.contains("cms-modal-open"),
      url: location.href,
      text: dialog ? dialog.textContent : "",
      imgSrc: dialog && dialog.querySelector("img") ? dialog.querySelector("img").getAttribute("src") : null,
    };
  });
}

test("6.2 T-DIALOG native: open content, focus, scroll lock, close by button returns focus", async () => {
  const browser = await launchBrowser();
  const site = await setup(browser);
  try {
    const { page } = site;
    await openDialog(page);
    const opened = await dialogState(page);
    assert.equal(opened.tag, "DIALOG");
    assert.equal(opened.open, true);
    assert.equal(opened.fallback, false);
    assert.equal(opened.labelledBy, opened.titleId);
    assert.equal(opened.titleText, "Turmeric Powder 200 g");
    assert.equal(opened.focusedId, opened.titleId, "focus moves to the heading");
    assert.equal(opened.scrollLocked, true);
    assert.match(opened.url, /cms-product=p_0001/);
    assert.match(opened.imgSrc || "", /_800\.webp$/, "dialog uses the largest width");
    assert.match(opened.text, /Ground turmeric for everyday cooking\./);
    assert.match(opened.text, /Pack size: 200 g/);
    assert.match(opened.text, /45/);

    await page.locator(".cms-dialog__close").click();
    await page.waitForFunction(() => {
      const d = document.querySelector(".cms-dialog");
      return d && d.tagName === "DIALOG" && d.open === false;
    });
    // The native close event (which unlocks scroll) is queued as a task.
    await page.waitForFunction(
      () => !document.documentElement.classList.contains("cms-modal-open"),
      null,
      { timeout: 5000 },
    );
    const closed = await dialogState(page);
    assert.equal(closed.open, false);
    assert.equal(closed.scrollLocked, false);
    assert.doesNotMatch(closed.url, /cms-product=/);
    assert.match(closed.focusedClass || "", /cms-card__link/, "focus returns to the opening card link");
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await site.context.close();
    await site.server.close();
    await browser.close();
  }
});

test("6.2 T-DIALOG native: Esc and backdrop close, Tab stays inside the dialog", async () => {
  const browser = await launchBrowser();
  const site = await setup(browser);
  try {
    const { page } = site;

    // Esc.
    await openDialog(page);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => {
      const d = document.querySelector(".cms-dialog");
      return d && d.tagName === "DIALOG" && d.open === false;
    });
    await page.waitForFunction(
      () => !document.documentElement.classList.contains("cms-modal-open"),
      null,
      { timeout: 5000 },
    );
    let state = await dialogState(page);
    assert.equal(state.scrollLocked, false);
    assert.doesNotMatch(state.url, /cms-product=/);

    // Backdrop: a click on the viewport corner lands on the modal backdrop.
    await openDialog(page);
    await page.mouse.click(8, 8);
    await page.waitForFunction(() => {
      const d = document.querySelector(".cms-dialog");
      return d && d.tagName === "DIALOG" && d.open === false;
    });

    // Focus trap walks: with a native modal the browser owns the cycle.
    // Chromium parks focus on BODY/the DIALOG element itself between
    // wraps (only the close button is sequentially focusable besides the
    // tabindex=-1 heading), so the trap assertion is the observable
    // contract: focus never reaches a background page control.
    await openDialog(page);
    const backgroundSelectors = [".cms-search", ".cms-card__link", ".cms-category", ".cms-sort", ".cms-chip"];
    let sawCloseButton = false;
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      const probe = await page.evaluate((sels) => {
        const a = document.activeElement;
        return {
          cls: a ? a.className : "",
          background: sels.some((s) => a && a.matches(s)),
        };
      }, backgroundSelectors);
      assert.equal(probe.background, false, `Tab ${i + 1} reached a background control`);
      if (/cms-dialog__close/.test(probe.cls)) sawCloseButton = true;
    }
    assert.equal(sawCloseButton, true, "Tab must reach the close button");
    await page.keyboard.press("Shift+Tab");
    const shiftProbe = await page.evaluate((sels) => {
      const a = document.activeElement;
      return sels.some((s) => a && a.matches(s));
    }, backgroundSelectors);
    assert.equal(shiftProbe, false, "Shift+Tab reached a background control");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => {
      const d = document.querySelector(".cms-dialog");
      return d && d.tagName === "DIALOG" && d.open === false;
    });
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await site.context.close();
    await site.server.close();
    await browser.close();
  }
});

test("6.2 T-DIALOG fallback (showModal removed): roles, trap, Esc and backdrop", async () => {
  const browser = await launchBrowser();
  const site = await setup(browser, { fallback: true });
  try {
    const { page } = site;
    await openDialog(page);
    let state = await dialogState(page);
    assert.equal(state.fallback, true);
    assert.equal(state.open, true);
    assert.equal(state.labelledBy, state.titleId);
    assert.equal(state.titleText, "Turmeric Powder 200 g");
    assert.equal(state.focusedId, state.titleId);
    assert.equal(state.scrollLocked, true);
    const attrs = await page.evaluate(() => {
      const d = document.querySelector(".cms-dialog--fallback");
      return { role: d.getAttribute("role"), modal: d.getAttribute("aria-modal") };
    });
    assert.deepEqual(attrs, { role: "dialog", modal: "true" });

    // Manual trap: heading -> close button -> back to heading.
    await page.keyboard.press("Tab");
    state = await dialogState(page);
    assert.match(state.focusedClass || "", /cms-dialog__close/);
    await page.keyboard.press("Tab");
    state = await dialogState(page);
    assert.equal(state.focusedId, state.titleId, "Tab wraps from last focusable to the heading");
    await page.keyboard.press("Shift+Tab");
    state = await dialogState(page);
    assert.match(state.focusedClass || "", /cms-dialog__close/, "Shift+Tab wraps to the last focusable");

    // Esc closes the fallback.
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => {
      const b = document.querySelector(".cms-dialog-backdrop");
      return b && b.hasAttribute("hidden");
    });
    state = await dialogState(page);
    assert.equal(state.scrollLocked, false);
    assert.match(state.focusedClass || "", /cms-card__link/);

    // Backdrop click closes the fallback.
    await openDialog(page);
    await page.mouse.click(8, 8);
    await page.waitForFunction(() => {
      const b = document.querySelector(".cms-dialog-backdrop");
      return b && b.hasAttribute("hidden");
    });
    assert.deepEqual(site.tracked.pageErrors, []);
  } finally {
    await site.context.close();
    await site.server.close();
    await browser.close();
  }
});
