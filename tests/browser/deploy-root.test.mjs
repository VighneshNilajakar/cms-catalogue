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

function safePath(root, urlPath) {
  const raw = decodeURIComponent((urlPath || "/").split("?")[0]);
  const rel = raw.split('/').filter(Boolean).join('/');
  const full = path.resolve(root, rel);
  if (!full.startsWith(root)) return null;
  return full;
}

async function startSiteServer(siteName) {
  const root = path.join(REPO, "sites", siteName);
  const handler = async (req, res) => {
    try {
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
  };
  // Loopback only (never all interfaces): IPv4 first, then the same port on IPv6 loopback when the
  // machine supports it, so "localhost" works whichever address family the browser tries first.
  const server = createServer(handler);
  await new Promise((resolve) => server.listen({ port: 0, host: "127.0.0.1" }, resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const servers = [server];
  try {
    const v6 = createServer(handler);
    await new Promise((resolve, reject) => {
      v6.once("error", reject);
      v6.listen({ port, host: "::1", ipv6Only: true }, resolve);
    });
    servers.push(v6);
  } catch {
    // No IPv6 loopback here (some containers and CI machines); IPv4 alone is enough.
  }
  return {
    port,
    close: () => Promise.all(servers.map((s) => new Promise((resolve) => s.close(() => resolve())))),
  };
}

const SITES = ["sunrise-kirana", "shree-stationery"];

for (const site of SITES) {
  test(`T-DEPLOY-ROOT (${site}): served at / on localhost and 127.0.0.1 with same-origin root-relative requests`, async () => {
    const server = await startSiteServer(site);
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();

    try {
      for (const hostName of ["localhost", "127.0.0.1"]) {
        const origin = `http://${hostName}:${server.port}`;
        const page = await context.newPage();
        const requests = [];
        page.on("request", (req) => requests.push(req.url()));

        await page.goto(`${origin}/`, { waitUntil: "networkidle" });
        await page.waitForFunction(() => {
          const root = document.getElementById("catalogue");
          return root && root.querySelector(".cms-card");
        }, null, { timeout: 15000 });

        // Smoke: cards and summary rendered.
        const smoke = await page.evaluate(() => {
          const root = document.getElementById("catalogue");
          return {
            cards: root ? root.querySelectorAll(".cms-card").length : 0,
            summary: root && root.querySelector(".cms-summary__count") ? root.querySelector(".cms-summary__count").textContent : "",
            hasApp: !!(root && root.querySelector(".cms-app")),
          };
        });
        assert.ok(smoke.cards > 0, `${site} ${hostName}: expected cards`);
        assert.ok((smoke.summary || "").length > 0, `${site} ${hostName}: expected summary`);
        assert.equal(smoke.hasApp, true);

        // Network log: every request is same-origin, root-relative, no site-folder prefix, no other origin.
        for (const url of requests) {
          const parsed = new URL(url);
          assert.equal(parsed.origin, origin, `${site} ${hostName}: off-origin request ${url}`);
          assert.equal(parsed.pathname.startsWith("/"), true);
          assert.equal(parsed.pathname.includes("/sites/"), false, `${site} ${hostName}: site-folder prefix in ${url}`);
          assert.equal(parsed.pathname.includes(site), false, `${site} ${hostName}: site name leaked in ${url}`);
        }

        // Also ensure CMS/data/config requests were actually made (not vacuously true).
        const paths = requests.map((u) => new URL(u).pathname);
        assert.ok(paths.some((p) => p === "/cms/cms.js"), `${site} ${hostName}: expected /cms/cms.js request`);
        assert.ok(paths.some((p) => p === "/cms/styles/cms.css"), `${site} ${hostName}: expected /cms/styles/cms.css request`);
        assert.ok(paths.some((p) => p === "/config/site.config.json"), `${site} ${hostName}: expected config request`);
        assert.ok(paths.some((p) => p.startsWith("/data/manifest")), `${site} ${hostName}: expected manifest request`);
        assert.ok(paths.some((p) => p.startsWith("/data/catalog.")), `${site} ${hostName}: expected catalog request`);

        await page.close();
      }
    } finally {
      await context.close();
      await browser.close();
      await server.close();
    }
  });
}
