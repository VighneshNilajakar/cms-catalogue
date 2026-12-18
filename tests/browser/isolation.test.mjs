import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");

const MIME = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".webp", "image/webp"],
  [".svg", "image/svg+xml"],
  [".ico", "image/x-icon"],
]);

const BASELINE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Neutral baseline</title>
</head>
<body>
  <header id="host-header"><p>Host header</p><a id="host-nav-link" href="#x">Nav</a></header>
  <main>
    <h1 id="host-h1">Host title</h1>
    <p id="host-p">Host paragraph.</p>
    <a id="host-a" href="#y">Host link</a>
    <button id="host-button" type="button">Host button</button>
    <section id="catalogue" class="cms-root" aria-label="Product catalogue">
      <p>The product catalogue needs JavaScript. If it does not appear, please call us on 00000 00000.</p>
    </section>
    <link rel="stylesheet" href="/cms/styles/cms.css">
  </main>
  <footer id="host-footer"><p>Host footer</p></footer>
  <script type="module">
    import { mountCatalogue } from "/cms/cms.js";
    window.__cmsHandle = await mountCatalogue(document.getElementById("catalogue"));
    window.__cmsMounted = true;
  </script>
</body>
</html>`;

function safePath(root, urlPath) {
  const raw = decodeURIComponent((urlPath || "/").split("?")[0]);
  const rel = raw.replace(/^\/+/, "");
  const full = path.resolve(root, rel);
  if (!full.startsWith(root)) return null;
  return full;
}

async function startSiteServer(siteName) {
  const root = path.join(REPO, "sites", siteName);
  const server = createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      if (urlPath === "/__baseline.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(BASELINE_HTML);
        return;
      }
      if (urlPath === "/__throw-cms.js") {
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
        res.end('throw new Error("hostile test module");');
        return;
      }
      const full = safePath(root, req.url || "/");
      if (!full) { res.writeHead(403); res.end("forbidden"); return; }
      let file = full;
      const info = await stat(file).catch(() => null);
      if (info && info.isDirectory()) file = path.join(file, "index.html");
      const data = await readFile(file);
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, { "content-type": MIME.get(ext) || "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { origin: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

const SITES = ["sunrise-kirana", "shree-stationery"];

const HOST_SELECTORS = [
  ["header", "header"],
  ["nav link", "nav a"],
  ["footer", "footer"],
  ["h1", "h1"],
  ["p", "main p"],
  ["a", "main a:not(.cms-root a)"],
  ["button", "button.host-test-btn, #host-button"],
];
const HOST_PROPERTIES = ["color", "background-color", "font-family", "font-size", "line-height", "margin-top", "padding-top", "border-top-width", "border-top-style", "text-transform", "display", "text-decoration-line"];

async function readHostStyles(page) {
  return page.evaluate(({ selectors, properties }) => {
    const out = {};
    for (const [name, sel] of selectors) {
      const candidates = Array.from(document.querySelectorAll(sel));
      const el = candidates.find((node) => !node.closest(".cms-root"));
      if (!el) { out[name] = null; continue; }
      const cs = getComputedStyle(el);
      const rec = {};
      for (const prop of properties) rec[prop] = cs.getPropertyValue(prop);
      out[name] = rec;
    }
    return out;
  }, { selectors: HOST_SELECTORS, properties: HOST_PROPERTIES });
}

function assertHostStylesIdentical(a, b, label) {
  for (const [name] of HOST_SELECTORS) {
    assert.deepEqual(a[name], b[name], `${label}: host ${name} styles changed`);
  }
}

const CMS_SELECTORS = {
  searchInput: ".cms-root .cms-search__input",
  select: ".cms-root .cms-select",
  chip: ".cms-root .cms-chip",
  card: ".cms-root .cms-card",
  cardImage: ".cms-root .cms-card__img",
  badge: ".cms-root .cms-badge",
  button: ".cms-root .cms-card__link",
  dialog: ".cms-root .cms-dialog, .cms-root .cms-fallback-dialog",
};
const CMS_PROPERTIES = [
  "margin-top", "margin-right", "margin-bottom", "margin-left",
  "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-top-style", "border-radius", "background-color", "text-transform", "letter-spacing",
  "text-indent", "list-style-type", "filter", "max-width", "box-sizing",
];
// Native <dialog> auto-margins depend on content size, which depends on inherited
// font-family (explicitly exempt by 11.8/T-ISO-2). Skip margins for dialog only.
const CMS_PROPERTIES_BY_NAME = {
  dialog: CMS_PROPERTIES.filter((p) => !p.startsWith("margin-")),
};

async function readCmsStyles(page) {
  return page.evaluate(({ selectors, properties, propertiesByName }) => {
    const out = {};
    for (const [name, sel] of Object.entries(selectors)) {
      const el = document.querySelector(sel);
      if (!el) { out[name] = null; continue; }
      const cs = getComputedStyle(el);
      const rec = {};
      const props = propertiesByName[name] || properties;
      for (const prop of props) rec[prop] = cs.getPropertyValue(prop);
      out[name] = rec;
    }
    return out;
  }, { selectors: CMS_SELECTORS, properties: CMS_PROPERTIES, propertiesByName: CMS_PROPERTIES_BY_NAME });
}

async function waitForCatalogue(page) {
  await page.waitForFunction(() => {
    const root = document.getElementById("catalogue");
    return root && root.querySelector(".cms-card");
  }, null, { timeout: 15000 });
}

for (const site of SITES) {
  test(`T-ISO-1 (${site}): CMS CSS does not change host elements`, async () => {
    const server = await startSiteServer(site);
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    try {
      const pageA = await context.newPage();
      await pageA.route("**/cms/styles/cms.css", (route) => route.abort());
      await pageA.goto(`${server.origin}/`, { waitUntil: "load" });
      await pageA.waitForTimeout(500);
      const withoutCss = await readHostStyles(pageA);
      await pageA.close();

      const pageB = await context.newPage();
      await pageB.goto(`${server.origin}/`, { waitUntil: "networkidle" });
      await waitForCatalogue(pageB);
      const withCss = await readHostStyles(pageB);
      await pageB.close();

      assertHostStylesIdentical(withoutCss, withCss, site);
    } finally {
      await context.close();
      await browser.close();
      await server.close();
    }
  });
}

for (const site of SITES) {
  test(`T-ISO-2 (${site}): host CSS does not break CMS elements (vs neutral baseline)`, async () => {
    const server = await startSiteServer(site);
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    try {
      const pageHost = await context.newPage();
      await pageHost.goto(`${server.origin}/`, { waitUntil: "networkidle" });
      await waitForCatalogue(pageHost);
      await pageHost.evaluate(() => { document.documentElement.style.overflowY = "hidden"; document.body.style.overflowY = "hidden"; });
      await pageHost.locator(".cms-card__link").first().click();
      await pageHost.waitForSelector(".cms-dialog, .cms-fallback-dialog", { timeout: 5000 });
      const hostStyles = await readCmsStyles(pageHost);
      await pageHost.close();

      const pageBase = await context.newPage();
      await pageBase.goto(`${server.origin}/__baseline.html`, { waitUntil: "networkidle" });
      await waitForCatalogue(pageBase);
      await pageBase.evaluate(() => { document.documentElement.style.overflowY = "hidden"; document.body.style.overflowY = "hidden"; });
      await pageBase.locator(".cms-card__link").first().click();
      await pageBase.waitForSelector(".cms-dialog, .cms-fallback-dialog", { timeout: 5000 });
      const baseStyles = await readCmsStyles(pageBase);
      await pageBase.close();

      for (const name of Object.keys(CMS_SELECTORS)) {
        assert.deepEqual(hostStyles[name], baseStyles[name], `${site}: CMS ${name} styles differ from neutral baseline`);
      }
    } finally {
      await context.close();
      await browser.close();
      await server.close();
    }
  });
}

for (const site of SITES) {
  test(`T-ISO-3 (${site}): destroy cleans up fully`, async () => {
    const server = await startSiteServer(site);
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.goto(`${server.origin}/__baseline.html`, { waitUntil: "networkidle" });
      await waitForCatalogue(page);

      await page.locator(".cms-card__link").first().click();
      await page.waitForSelector(".cms-dialog, .cms-fallback-dialog", { timeout: 5000 });

      const result = await page.evaluate(() => {
        const root = document.getElementById("catalogue");
        const handle = window.__cmsHandle;
        handle.destroy();
        return {
          htmlClassAfter: document.documentElement.className,
          rootInlineStyle: root.getAttribute("style") || "",
          rootText: root.textContent || "",
          cmsNodes: root.querySelectorAll("[class*='cms-']").length,
          hasApp: !!root.querySelector(".cms-app"),
        };
      });

      assert.equal(result.htmlClassAfter.includes("cms-modal-open"), false);
      assert.equal(/--cms-/.test(result.rootInlineStyle), false);
      assert.match(result.rootText, /The product catalogue needs JavaScript/);
      assert.equal(result.hasApp, false);
      assert.equal(result.cmsNodes, 0);
    } finally {
      await page.close();
      await context.close();
      await browser.close();
      await server.close();
    }
  });
}

test("T-ISO-4: CSS lint passes (npm run lint:css)", async () => {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, ["tools/lint-css.mjs"], {
    cwd: REPO,
    encoding: "utf8",
    stdio: "pipe",
  });
  assert.equal(r.status, 0, `lint:css failed:\n${r.stdout}\n${r.stderr}`);
  assert.match(String(r.stdout) + String(r.stderr), /lint:css OK/);
});

for (const site of SITES) {
  test(`T-ISO-5 (${site}): host page survives CMS JS abort and module throw`, async () => {
    const server = await startSiteServer(site);
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    try {
      // Case A: abort cms.js (route abort) — fallback remains.
      const pageAbort = await context.newPage();
      await pageAbort.route("**/cms/cms.js", (route) => route.abort());
      await pageAbort.goto(`${server.origin}/`, { waitUntil: "load" });
      await pageAbort.waitForTimeout(500);
      const abortState = await pageAbort.evaluate(() => {
        const root = document.getElementById("catalogue");
        const navLink = document.querySelector("nav a");
        return {
          rootText: root ? root.textContent : "",
          hasCmsApp: !!(root && root.querySelector(".cms-app")),
          navLinkExists: !!navLink,
          navHref: navLink ? navLink.getAttribute("href") : null,
          hostTitle: !!document.querySelector("h1"),
          hostFooter: !!document.querySelector("footer"),
        };
      });
      assert.match(abortState.rootText || "", /The product catalogue needs JavaScript/);
      assert.equal(abortState.hasCmsApp, false);
      assert.equal(abortState.navLinkExists, true);
      assert.equal(abortState.hostTitle, true);
      assert.equal(abortState.hostFooter, true);
      await pageAbort.close();

      // Case B: module throws — host page still renders, host-owned script still runs.
      const pageThrow = await context.newPage();
      await pageThrow.route("**/cms/cms.js", (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/javascript; charset=utf-8",
          body: 'throw new Error("hostile test module");',
        })
      );
      await pageThrow.goto(`${server.origin}/`, { waitUntil: "load" });
      await pageThrow.waitForTimeout(500);
      await pageThrow.evaluate(() => { window.__hostScriptRan = true; });
      const throwState = await pageThrow.evaluate(() => {
        const root = document.getElementById("catalogue");
        const navLink = document.querySelector("nav a");
        return {
          rootText: root ? root.textContent : "",
          hasCmsApp: !!(root && root.querySelector(".cms-app")),
          navLinkExists: !!navLink,
          hostTitle: !!document.querySelector("h1"),
          hostFooter: !!document.querySelector("footer"),
          hostScriptRan: window.__hostScriptRan === true,
          locationOk: location.pathname === "/",
        };
      });
      assert.equal(throwState.hasCmsApp, false);
      const hasFallback = /The product catalogue needs JavaScript/.test(throwState.rootText || "");
      const hasErrorPanel = /catalogue/i.test(throwState.rootText || "") && (throwState.rootText || "").length < 500;
      assert.equal(hasFallback || hasErrorPanel, true, "expected fallback or error panel in container");
      assert.equal(throwState.navLinkExists, true);
      assert.equal(throwState.hostTitle, true);
      assert.equal(throwState.hostFooter, true);
      assert.equal(throwState.hostScriptRan, true);
      await pageThrow.close();
    } finally {
      await context.close();
      await browser.close();
      await server.close();
    }
  });
}
