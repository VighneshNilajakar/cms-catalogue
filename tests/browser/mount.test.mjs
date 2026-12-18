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
  page.on("console", (msg) => {
    if (msg.type() === "error") {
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
