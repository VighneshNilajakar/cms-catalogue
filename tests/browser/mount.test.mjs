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
]);

function safePath(urlPath) {
  const raw = decodeURIComponent((urlPath || "/").split("?")[0]);
  const mapped = raw.startsWith("/img/")
    ? path.join("sites", "sunrise-kirana", raw)
    : raw;
  const rel = mapped.replace(/^\/+/, "");
  const full = path.resolve(REPO, rel);
  if (!full.startsWith(REPO)) return null;
  return full;
}

async function startServer() {
  const server = createServer(async (req, res) => {
    try {
      const full = safePath(req.url || "/");
      if (!full) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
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
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

test("4.8 T-MOUNT: smoke page mounts, renders cards, no console errors, destroy cleans up", async () => {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  const diagnosticLines = [];
  page.on("console", (msg) => {
    if (msg.type() === "warning" && /cms diagnostic/.test(msg.text())) diagnosticLines.push(msg.text());
    if (msg.type() === "error" && !/favicon\.ico/.test(msg.location().url || "")) {
      consoleErrors.push(`[${msg.type()}] ${msg.text()}`);
    }
  });
  page.on("requestfailed", (req) => {
    const failure = req.failure();
    const url = req.url();
    if (failure && !/favicon\.ico/.test(url)) {
      consoleErrors.push(`[requestfailed] ${url} ${failure.errorText}`);
    }
  });

  try {
    await page.goto(`${server.origin}/tests/browser/mount-smoke.html`, {
      waitUntil: "networkidle",
    });

    await page.waitForFunction(() => window.__cmsMounted === true || window.__cmsMounted === false);
    const mountState = await page.evaluate(() => ({
      mounted: window.__cmsMounted,
      error: window.__cmsError,
    }));
    assert.equal(mountState.error, null);
    assert.equal(mountState.mounted, true);

    const cards = page.locator(".cms-card");
    const count = await cards.count();
    assert.ok(count > 0, `expected rendered cards, got ${count}`);

    // Hidden elements stay hidden: the update bar and the refresh notice are not visible on a fresh load.
    assert.equal(await page.locator(".cms-update-bar").isVisible(), false, "update bar must be hidden on a fresh load");
    assert.equal(await page.locator(".cms-notice").isVisible(), false, "refresh notice must be hidden on a fresh load");

    // Card parts are stacked, not run together on one line (5.7): name below brand, price below name.
    const boxes = await page.evaluate(() => {
      const card = document.querySelector(".cms-card");
      const rect = (sel) => {
        const el = card.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom };
      };
      return { brand: rect(".cms-card__brand"), name: rect(".cms-card__name"), price: rect(".cms-card__price") };
    });
    if (boxes.brand) assert.ok(boxes.name.top >= boxes.brand.bottom - 1, "card name is below the brand");
    assert.ok(boxes.price.top >= boxes.name.bottom - 1, "card price is below the name");

    // Console diagnostics are aggregated (7.8): far fewer lines than hidden products.
    assert.ok(diagnosticLines.length <= 10, `expected aggregated diagnostics, got ${diagnosticLines.length} lines`);

    const summary = await page.locator(".cms-summary__count").textContent();
    assert.ok(summary && summary.length > 0, "summary count rendered");

    // Destroy cleans up: fallback restored, no CMS nodes remain.
    const destroyed = await page.evaluate(() => {
      const root = document.getElementById("catalogue");
      const handle = window.__cmsHandle;
      handle.destroy();
      return {
        text: root.textContent,
        cmsNodes: root.querySelectorAll("[class*='cms-']").length,
        hasApp: !!root.querySelector(".cms-app"),
      };
    });
    assert.match(destroyed.text || "", /Loading catalogue/);
    assert.equal(destroyed.hasApp, false);
    assert.equal(destroyed.cmsNodes, 0);

    // Filter out benign favicon requests if any; fail on real console/page errors.
    const badConsole = consoleErrors.filter((line) => !/favicon\.ico/.test(line));
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(badConsole, []);
  } finally {
    await context.close();
    await browser.close();
    await server.close();
  }
});
