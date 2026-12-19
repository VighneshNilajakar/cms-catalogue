// Shared browser-test harness (Phase 6). Two server shapes:
//  - startSiteServer: tools/serve.mjs serving one site root at "/" (the
//    genuine root-deployment shape used by the demo sites).
//  - startMappedServer: the REPO root (so /cms/src/** and
//    /tests/browser/host.html resolve), with /data/, /img/ and /config/
//    mapped onto one site-root-like directory (a scenario fixture or a
//    generated build/ dataset). The ?cmsAlt=1 hook mirrors serve.mjs.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { startServer as startToolsServer } from "../../tools/serve.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, "..", "..");
export const HOST_PAGE = "/tests/browser/host.html";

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

function safeJoin(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const parts = [];
  for (const part of decoded.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  const full = path.join(root, ...parts);
  return full.startsWith(root) ? full : null;
}

export async function startMappedServer({ dataRoot = null, imgRoot = null, configRoot = null } = {}) {
  const roots = [
    ["/data/", dataRoot ? path.join(dataRoot, "data") : null],
    ["/img/", imgRoot ? path.join(imgRoot, "img") : dataRoot ? path.join(dataRoot, "data", "..", "img") : null],
    ["/config/", configRoot ? path.join(configRoot, "config") : dataRoot ? path.join(dataRoot, "config") : null],
  ];
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      let pathname = url.pathname;
      if (pathname === "/data/manifest.json" && url.searchParams.get("cmsAlt") === "1" && dataRoot) {
        pathname = "/data/manifest.alt.json";
      }
      let root = REPO;
      let relative = pathname;
      for (const [prefix, mapped] of roots) {
        if (mapped && pathname.startsWith(prefix)) {
          root = mapped;
          relative = pathname.slice(prefix.length - 1);
          break;
        }
      }
      let file = safeJoin(root, relative);
      if (!file) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
      const info = await stat(file).catch(() => null);
      if (info && info.isDirectory()) file = path.join(file, "index.html");
      const data = await readFile(file);
      const ext = path.extname(file).toLowerCase();
      const base = path.basename(file);
      const contentType = MIME.get(ext) || "application/octet-stream";
      const headers = {
        "content-type": contentType,
        "cache-control": base.startsWith("manifest") ? "no-cache" : "public, max-age=600",
        "vary": "Accept-Encoding",
      };
      const accept = String(req.headers["accept-encoding"] || "");
      const compressible = /^(text\/|application\/json|image\/svg\+xml)/.test(contentType);
      if (compressible && /\bgzip\b/.test(accept) && data.length >= 256) {
        const gz = gzipSync(data);
        headers["content-encoding"] = "gzip";
        headers["content-length"] = String(gz.length);
        res.writeHead(200, headers);
        res.end(req.method === "HEAD" ? undefined : gz);
        return;
      }
      headers["content-length"] = String(data.length);
      res.writeHead(200, headers);
      res.end(req.method === "HEAD" ? undefined : data);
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
    port,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export async function startSiteServer(siteRootAbs) {
  const handle = await startToolsServer(siteRootAbs);
  return { origin: handle.url.replace(/\/$/, ""), port: handle.port, close: handle.close };
}

export async function launchBrowser() {
  return chromium.launch({ headless: true });
}

// Records requests, console errors and page errors. Favicon noise is
// filtered out of the error lists (a 404 favicon is not a CMS failure).
export function trackPage(page) {
  const tracked = { requests: [], consoleErrors: [], pageErrors: [], diagnostics: [] };
  page.on("request", (req) => tracked.requests.push(req.url()));
  page.on("pageerror", (err) => tracked.pageErrors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "warning" && /cms diagnostic/.test(msg.text())) tracked.diagnostics.push(msg.text());
    if (msg.type() === "error" && !/favicon\.ico/.test(msg.location().url || "")) {
      tracked.consoleErrors.push(`[${msg.type()}] ${msg.text()}`);
    }
  });
  return tracked;
}

export function requestsSince(tracked, index) {
  return tracked.requests.slice(index);
}

export async function waitForCards(page, min = 1) {
  await page.waitForFunction(
    (n) => document.querySelectorAll(".cms-card").length >= n,
    min,
    { timeout: 30000 },
  );
}

// Product ids in DOM order, read from the card link hrefs.
export async function cardIds(page) {
  return page.evaluate(() => {
    const ids = [];
    for (const link of document.querySelectorAll(".cms-card__link")) {
      const href = link.getAttribute("href") || "";
      const m = /[?&]cms-product=([^&#]+)/.exec(href);
      ids.push(m ? decodeURIComponent(m[1]) : href);
    }
    return ids;
  });
}

export async function waitForCardIds(page, expected) {
  await page.waitForFunction(
    (want) => {
      const links = document.querySelectorAll(".cms-card__link");
      if (links.length !== want.length) return false;
      return [...links].every((link, i) => {
        const href = link.getAttribute("href") || "";
        const m = /[?&]cms-product=([^&#]+)/.exec(href);
        return (m ? decodeURIComponent(m[1]) : href) === want[i];
      });
    },
    expected,
    { timeout: 15000 },
  );
}

export async function gotoHost(page, origin, suffix = "") {
  await page.goto(`${origin}${HOST_PAGE}${suffix}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__cmsSettled === true, null, { timeout: 30000 });
}

// Wait until the host page mount promise settled AND (cards rendered or an
// error panel is present). Resolves to "cards" | "error" | "empty".
export async function waitForHostOutcome(page) {
  await gotoHostSettled(page);
  return page.evaluate(() => {
    if (document.querySelector(".cms-error")) return "error";
    if (document.querySelector(".cms-card")) return "cards";
    if (document.querySelector(".cms-summary__empty")) return "empty";
    return "none";
  });
}

async function gotoHostSettled(page) {
  await page.waitForFunction(() => window.__cmsSettled === true, null, { timeout: 30000 });
}
