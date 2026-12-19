// Step 6.3: T-URL-BROWSER and T-URL-HOSTPUSH-1..3 exactly as named in
// Architecture.md 14.4 (host page with #contact, ?utm=a%20b and its own
// history.state properties including cmsDialog and __cmsCatalogueV1).
// Assertions per 12.3.1/12.4: a control close never changes history
// length or position, host state and foreign URL parts are never
// altered, and the CMS installs no wrapper on the History API.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  REPO,
  gotoHost,
  launchBrowser,
  startMappedServer,
  trackPage,
  waitForCards,
} from "../helpers/browser.mjs";

const SUNRISE = path.join(REPO, "sites", "sunrise-kirana");
const BASE_SUFFIX = "?utm=a%20b#contact";
const HOST_STATE = { cmsDialog: "host-dialog-value", __cmsCatalogueV1: { nested: [1, 2] }, hostMarker: "keep-me" };

let server;
let browser;

before(async () => {
  server = await startMappedServer({ dataRoot: SUNRISE });
  browser = await launchBrowser();
});

after(async () => {
  await browser.close();
  await server.close();
});

async function freshPage(suffix = BASE_SUFFIX) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const tracked = trackPage(page);
  await gotoHost(page, server.origin, suffix);
  await page.waitForFunction(() => document.querySelectorAll(".cms-card").length > 0, null, {
    timeout: 30000,
  });
  return { context, page, tracked };
}

async function setHostState(page) {
  await page.evaluate((state) => {
    history.replaceState(state, "", location.href);
  }, HOST_STATE);
}

async function hist(page) {
  return page.evaluate(() => ({
    length: history.length,
    url: location.href,
    search: location.search,
    hash: location.hash,
    state: history.state,
    dialogOpen: (() => {
      const d = document.querySelector(".cms-dialog");
      if (!d) return false;
      return d.tagName === "DIALOG" ? d.open : !d.closest(".cms-dialog-backdrop")?.hasAttribute("hidden");
    })(),
    dialogTitle: (() => {
      const t = document.getElementById("cms-dialog-title");
      return t ? t.textContent : null;
    })(),
  }));
}

async function waitDialog(page, open) {
  await page.waitForFunction(
    (want) => {
      const d = document.querySelector(".cms-dialog");
      if (!d) return want === false;
      const isOpen = d.tagName === "DIALOG" ? d.open : !d.closest(".cms-dialog-backdrop")?.hasAttribute("hidden");
      return isOpen === want;
    },
    open,
    { timeout: 10000 },
  );
}

// After a control close the replaceState removing cms-product runs from
// the queued native close event; wait for the URL to settle.
async function waitNoProduct(page) {
  await page.waitForFunction(() => !location.href.includes("cms-product="), null, { timeout: 5000 });
}

async function firstCardId(page) {
  return page.evaluate(() => {
    const link = document.querySelector(".cms-card__link");
    const href = link.getAttribute("href") || "";
    const m = /cms-product=([^&#]+)/.exec(href);
    return m ? decodeURIComponent(m[1]) : null;
  });
}

async function openFirst(page) {
  const id = await firstCardId(page);
  await page.locator(".cms-card__link").first().click();
  await waitDialog(page, true);
  return id;
}

function assertHostPreserved(state) {
  assert.deepEqual(state.state, HOST_STATE, "host history.state must be deep-equal");
  assert.equal(state.hash, "#contact", "host fragment preserved");
  assert.ok(state.search.includes("utm=a%20b"), `utm byte-for-byte preserved in ${state.search}`);
}

test("6.3 T-URL-BROWSER: open pushes one entry; close by button replaces without navigating", async () => {
  const { context, page, tracked } = await freshPage();
  try {
    await setHostState(page);
    const beforeOpen = await hist(page);
    const id = await openFirst(page);
    const opened = await hist(page);
    assert.equal(opened.length, beforeOpen.length + 1, "open pushes exactly one entry");
    assert.ok(opened.url.includes(`cms-product=${id}`));
    assertHostPreserved(opened);

    await page.locator(".cms-dialog__close").click();
    await waitDialog(page, false);
    await waitNoProduct(page);
    const closed = await hist(page);
    assert.equal(closed.length, opened.length, "close must not change history.length");
    assert.doesNotMatch(closed.url, /cms-product=/);
    assertHostPreserved(closed);
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
  }
});

test("6.3 T-URL-BROWSER: close by Esc and by backdrop never change length or position", async () => {
  const { context, page, tracked } = await freshPage();
  try {
    await setHostState(page);
    for (const mode of ["esc", "backdrop"]) {
      await openFirst(page);
      const opened = await hist(page);
      if (mode === "esc") {
        await page.keyboard.press("Escape");
      } else {
        await page.mouse.click(8, 8);
      }
      await waitDialog(page, false);
      await waitNoProduct(page);
      const closed = await hist(page);
      assert.equal(closed.length, opened.length, `${mode} close changed history.length`);
      assert.doesNotMatch(closed.url, /cms-product=/);
      assertHostPreserved(closed);
    }
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
  }
});

test("6.3 T-URL-BROWSER: Back closes, Forward reopens, Back-then-Forward reopens again", async () => {
  const { context, page, tracked } = await freshPage();
  try {
    await setHostState(page);
    const id = await openFirst(page);
    const opened = await hist(page);

    await page.goBack();
    await waitDialog(page, false);
    let state = await hist(page);
    assert.doesNotMatch(state.url, /cms-product=/);
    assert.equal(state.length, opened.length);
    assertHostPreserved(state);

    await page.goForward();
    await waitDialog(page, true);
    state = await hist(page);
    assert.ok(state.url.includes(`cms-product=${id}`), "Forward reopens the same product");
    assert.equal(state.length, opened.length);
    assertHostPreserved(state);

    await page.goBack();
    await waitDialog(page, false);
    await page.goForward();
    await waitDialog(page, true);
    state = await hist(page);
    assert.ok(state.url.includes(`cms-product=${id}`), "Back-then-Forward reopens");
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
  }
});

test("6.3 T-URL-BROWSER: direct link and reload open without pushing; invalid and ineligible ids are normalised", async () => {
  // Control: a plain load's history length (Chromium seeds the initial
  // about:blank entry, so absolute lengths are compared against this).
  let controlLength;
  {
    const { context, page } = await freshPage();
    try {
      controlLength = (await hist(page)).length;
    } finally {
      await context.close();
    }
  }
  // Direct link (fresh page so history.length is its own).
  {
    const { context, page, tracked } = await freshPage(`?utm=a%20b&cms-product=p_0001#contact`);
    try {
      await waitDialog(page, true);
      const state = await hist(page);
      assert.equal(state.dialogTitle, "Turmeric Powder 200 g");
      assert.equal(state.length, controlLength, "deep link opens with no history push");
      assertHostPreserved({ ...state, state: state.state ?? HOST_STATE });
      await page.locator(".cms-dialog__close").click();
      await waitDialog(page, false);
      await page.waitForFunction(() => !location.href.includes("cms-product="), null, { timeout: 5000 });
      const closed = await hist(page);
      assert.equal(closed.length, controlLength, "close from a direct link replaces only");
      assert.doesNotMatch(closed.url, /cms-product=/);
      assert.equal(closed.hash, "#contact");
      assert.deepEqual(tracked.pageErrors, []);
    } finally {
      await context.close();
    }
  }
  // Reload with the dialog open.
  {
    const { context, page } = await freshPage();
    try {
      await openFirst(page);
      const opened = await hist(page);
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForFunction(() => window.__cmsSettled === true, null, { timeout: 30000 });
      await waitDialog(page, true);
      const reloaded = await hist(page);
      assert.equal(reloaded.length, opened.length, "reload keeps the same entry");
      assert.equal(reloaded.dialogTitle, opened.dialogTitle);
      await page.keyboard.press("Escape");
      await waitDialog(page, false);
      await waitNoProduct(page);
      const closed = await hist(page);
      assert.equal(closed.length, opened.length);
      assert.doesNotMatch(closed.url, /cms-product=/);
    } finally {
      await context.close();
    }
  }
  // Invalid id (pattern failure) and ineligible id (p_0004 has no stock).
  for (const bad of ["nope%21%21", "p_0004"]) {
    const { context, page, tracked } = await freshPage(`?utm=a%20b&cms-product=${bad}#contact`);
    try {
      await page.waitForSelector(".cms-card");
      const state = await hist(page);
      assert.equal(state.dialogOpen, false, `no dialog for cms-product=${bad}`);
      assert.doesNotMatch(state.url, /cms-product=/, "only cms-product is removed");
      assert.equal(state.length, controlLength, "normalisation replaces, never pushes");
      assert.ok(state.search.includes("utm=a%20b"));
      assert.equal(state.hash, "#contact");
      assert.deepEqual(tracked.pageErrors, []);
    } finally {
      await context.close();
    }
  }
});

test("6.3 T-URL-BROWSER destroy(): closes dialog, removes only cms-product, idempotent", async () => {
  const { context, page, tracked } = await freshPage();
  try {
    await setHostState(page);
    await page.locator(".cms-search").fill("turmeric");
    await page.waitForFunction(() => document.querySelectorAll(".cms-card").length === 1);
    const id = await openFirst(page);
    const opened = await hist(page);
    assert.ok(opened.url.includes("cms_q=turmeric") || opened.url.includes("cms_q=turmeric".toLowerCase()));

    await page.evaluate(() => window.__cmsHandle.destroy());
    await page.waitForFunction(() => document.querySelector(".cms-dialog") === null);
    const after = await hist(page);
    assert.equal(after.length, opened.length, "destroy must not change history.length");
    assert.doesNotMatch(after.url, /cms-product=/, "destroy removes cms-product from the entry");
    assert.ok(after.url.includes(`cms-product=${id}`) === false);
    assert.ok(after.search.includes("cms_q=turmeric"), "other CMS params are left in place (12.7)");
    assertHostPreserved(after);
    const fallbackText = await page.evaluate(() => document.getElementById("catalogue").textContent);
    assert.match(fallbackText, /Loading catalogue/);
    assert.equal(await page.locator(".cms-app").count(), 0);

    // Idempotent: second destroy writes nothing and throws nothing.
    const lenBefore = (await hist(page)).length;
    await page.evaluate(() => window.__cmsHandle.destroy());
    const again = await hist(page);
    assert.equal(again.length, lenBefore);
    assert.equal(again.url, after.url);
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
  }
});

test("6.3 T-URL-HOSTPUSH-1: host push while dialog open (with cms-product), close by button/Esc/backdrop keeps host entry", async () => {
  const { context, page, tracked } = await freshPage();
  try {
    await setHostState(page);
    for (const mode of ["button", "esc", "backdrop"]) {
      const id = await openFirst(page);
      await page.evaluate(() => {
        history.pushState(history.state, "", location.pathname + location.search + location.hash);
      });
      let state = await hist(page);
      assert.equal(state.dialogOpen, true, "host push fires no popstate; dialog stays open");
      assert.ok(state.url.includes(`cms-product=${id}`), "host URL still names the product");
      const lenAtPush = state.length;

      if (mode === "button") await page.locator(".cms-dialog__close").click();
      else if (mode === "esc") await page.keyboard.press("Escape");
      else await page.mouse.click(8, 8);
      await waitDialog(page, false);
      // The replaceState removing cms-product runs from the queued native
      // close event; wait for the URL to reach its settled form.
      await page.waitForFunction(() => !location.href.includes("cms-product="), null, { timeout: 5000 });

      state = await hist(page);
      assert.equal(state.length, lenAtPush, `${mode}: close changed history.length`);
      assert.doesNotMatch(state.url, /cms-product=/, `${mode}: only cms-product removed from current entry`);
      assertHostPreserved(state);
      // The host's entry is still current: the catalogue is still mounted
      // on this page (the close did not navigate anywhere). (.cms-app
      // nests appRoot + shell, so presence — not an exact count — is the
      // assertion.)
      assert.ok((await page.locator(".cms-app").count()) >= 1);
    }
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
  }
});

test("6.3 T-URL-HOSTPUSH-2: host push without cms-product is not detected or written; Back behaviour follows the URL", async () => {
  const { context, page, tracked } = await freshPage();
  try {
    await setHostState(page);

    // Identity: the CMS has installed no own-property wrapper.
    const identity = await page.evaluate(() => ({
      ownPush: Object.prototype.hasOwnProperty.call(history, "pushState"),
      ownReplace: Object.prototype.hasOwnProperty.call(history, "replaceState"),
      protoPush: history.pushState === History.prototype.pushState,
      protoReplace: history.replaceState === History.prototype.replaceState,
    }));
    assert.deepEqual(identity, { ownPush: false, ownReplace: false, protoPush: true, protoReplace: true });

    // Counting wrappers installed by the TEST (not the CMS).
    await page.evaluate(() => {
      window.__histCalls = { push: 0, replace: 0 };
      const op = history.pushState.bind(history);
      const orr = history.replaceState.bind(history);
      history.pushState = (...a) => {
        window.__histCalls.push += 1;
        return op(...a);
      };
      history.replaceState = (...a) => {
        window.__histCalls.replace += 1;
        return orr(...a);
      };
    });
    const calls = () => page.evaluate(() => ({ ...window.__histCalls }));

    await openFirst(page);
    let delta = await calls();
    assert.equal(delta.push, 1, "dialog open pushes exactly once (through the test spy)");

    // Host pushes a URL without cms-product while the dialog is open.
    await page.evaluate(() => {
      history.pushState(history.state, "", `${location.pathname}?utm=a%20b#contact`);
    });
    let state = await hist(page);
    assert.equal(state.dialogOpen, true, "no popstate: dialog stays open, CMS not notified");
    delta = await calls();
    assert.equal(delta.push, 2, "only the host's own push happened; CMS wrote nothing");

    // Close by button writes nothing and keeps the host entry current.
    await page.locator(".cms-dialog__close").click();
    await waitDialog(page, false);
    delta = await calls();
    assert.deepEqual(delta, { push: 2, replace: 0 }, "close after host push writes nothing");
    state = await hist(page);
    assert.equal(state.url.endsWith("?utm=a%20b#contact"), true, "host entry still current");
    assertHostPreserved(state);

    // Reopen (pushes), host-push without cms-product again, then Back twice:
    // to the entry naming the same product (unchanged) and then to an
    // entry without it (closes), with no CMS history writes either way.
    await openFirst(page);
    await page.evaluate(() => {
      history.pushState(history.state, "", `${location.pathname}?utm=a%20b#contact`);
    });
    await waitDialog(page, true);
    const beforeBacks = await calls();
    const lenBeforeBacks = (await hist(page)).length;

    await page.goBack();
    // Entry naming the same product: dialog unchanged.
    await page.waitForTimeout(150);
    state = await hist(page);
    assert.equal(state.dialogOpen, true, "Back to same-product entry leaves dialog unchanged");
    assert.deepEqual(await calls(), beforeBacks, "popstate handling writes no history");

    await page.goBack();
    await waitDialog(page, false);
    state = await hist(page);
    assert.doesNotMatch(state.url, /cms-product=/);
    assert.equal(state.length, lenBeforeBacks);
    assert.deepEqual(await calls(), beforeBacks, "popstate close writes no history");
    assertHostPreserved(state);
    assert.deepEqual(tracked.pageErrors, []);
  } finally {
    await context.close();
  }
});

test("6.3 T-URL-HOSTPUSH-3: destroy() before and after a host push", async () => {
  // Order 1: destroy() first, then the host pushes.
  {
    const { context, page, tracked } = await freshPage();
    try {
      await setHostState(page);
      await openFirst(page);
      const opened = await hist(page);
      await page.evaluate(() => window.__cmsHandle.destroy());
      let state = await hist(page);
      assert.equal(state.length, opened.length);
      assert.doesNotMatch(state.url, /cms-product=/, "leaving entry loses cms-product");
      assertHostPreserved(state);

      await page.evaluate(() => {
        history.pushState(history.state, "", `${location.pathname}?utm=a%20b#contact`);
      });
      state = await hist(page);
      assert.equal(state.length, opened.length + 1, "host push adds its entry");
      assert.equal(state.url.endsWith("?utm=a%20b#contact"), true, "host entry untouched");

      await page.goBack();
      state = await hist(page);
      assert.doesNotMatch(state.url, /cms-product=/, "earlier entry stayed cleaned");
      // Idempotent after everything.
      await page.evaluate(() => window.__cmsHandle.destroy());
      assert.deepEqual(tracked.pageErrors, []);
    } finally {
      await context.close();
    }
  }
  // Order 2: host pushes first (without cms-product), then destroy() writes nothing.
  {
    const { context, page, tracked } = await freshPage();
    try {
      await setHostState(page);
      await page.evaluate(() => {
        window.__histCalls = { push: 0, replace: 0 };
        const orr = history.replaceState.bind(history);
        history.replaceState = (...a) => {
          window.__histCalls.replace += 1;
          return orr(...a);
        };
      });
      await openFirst(page);
      await page.evaluate(() => {
        history.pushState(history.state, "", `${location.pathname}?utm=a%20b#contact`);
      });
      const atPush = await hist(page);
      await page.evaluate(() => window.__cmsHandle.destroy());
      const state = await hist(page);
      assert.equal(state.length, atPush.length, "destroy after host push changes no length");
      assert.equal(state.url, atPush.url, "destroy after host push writes nothing to the entry");
      assert.deepEqual(
        await page.evaluate(() => ({ ...window.__histCalls })),
        { push: 0, replace: 0 },
        "destroy made no history call",
      );
      assert.equal(state.dialogOpen, false);
      const fallbackText = await page.evaluate(() => document.getElementById("catalogue").textContent);
      assert.match(fallbackText, /Loading catalogue/);
      await page.evaluate(() => window.__cmsHandle.destroy());
      assert.deepEqual(tracked.pageErrors, []);
    } finally {
      await context.close();
    }
  }
});
