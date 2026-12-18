#!/usr/bin/env node
// Dev/test server (Architecture.md 15.5, 14.3; step 3.6).
// Node http/zlib/fs only. Serves one site root AT "/" so root-relative
// paths behave as on the production host (15.1/15.2):
//   node tools/serve.mjs <siteDir> [--port <n>] [--host <h>]
//   npm run serve -- <siteDir>
//
// Headers resemble GitHub Pages (14.3): hashed data files and images get
// `public, max-age=600`; manifest.json (and its alt) get `no-cache` so the
// manifest is revalidated on every load (7.3). Every response carries a
// strong ETag (SHA-256 of the identity bytes) and Last-Modified;
// If-None-Match yields 304. gzip is applied to compressible types when the
// client sends Accept-Encoding: gzip.
//
// Test hook (version-change / manifest-only-update scenarios, 14.8):
// GET /data/manifest.json?cmsAlt=1 serves data/manifest.alt.json when it
// exists (404 when it does not); any other cmsAlt value serves the primary
// manifest. The alt snapshot's hashed files are already present in data/.

import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { extname, join, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

const COMPRESSIBLE = new Set([".html", ".css", ".js", ".mjs", ".json", ".svg", ".txt", ".md", ".xml"]);
const GZIP_MIN_BYTES = 256;

export function cacheControlFor(pathname) {
  const base = pathname.split("/").pop() ?? "";
  if (base === "manifest.json" || base === "manifest.alt.json") return "no-cache";
  // Everything else (hashed data files, hashed images, and ordinary site
  // files alike) mirrors the 600 s GitHub Pages cache lifetime (14.3).
  return "public, max-age=600";
}

function safeJoin(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  // Treat backslashes as separators too, so %5c tricks cannot escape on
  // Windows; then confine the result under the site root.
  const portable = decoded.replaceAll("\\", "/");
  const parts = [];
  for (const part of portable.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  const resolved = join(root, ...parts);
  if (resolved !== root && !resolved.startsWith(root + sep)) return null;
  return resolved;
}

const etagFor = (bytes) => `"${createHash("sha256").update(bytes).digest("hex")}"`;

export function createSiteServer(siteRoot) {
  const root = resolve(siteRoot);
  return createServer((req, res) => {
    const sendText = (status, text) => {
      const body = Buffer.from(text, "utf8");
      res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "content-length": body.length });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD", "content-length": 0 });
      res.end();
      return;
    }
    let url;
    try {
      url = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      sendText(400, "Bad Request\n");
      return;
    }
    const pathname = url.pathname;
    const wantsAlt = pathname === "/data/manifest.json" && url.searchParams.get("cmsAlt") === "1";

    let filePath = safeJoin(root, wantsAlt ? "/data/manifest.alt.json" : pathname);
    if (!filePath) {
      sendText(404, "Not Found\n");
      return;
    }
    if (wantsAlt && !existsSync(filePath)) {
      sendText(404, "Not Found\n");
      return;
    }
    if (existsSync(filePath) && statSync(filePath).isDirectory()) {
      const index = join(filePath, "index.html");
      if (existsSync(index)) filePath = index;
      else {
        sendText(404, "Not Found\n");
        return;
      }
    }
    if (!existsSync(filePath)) {
      sendText(404, "Not Found\n");
      return;
    }

    const bytes = readFileSync(filePath);
    const stat = statSync(filePath);
    const etag = etagFor(bytes);
    const headers = {
      "content-type": MIME_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream",
      "cache-control": cacheControlFor(pathname),
      etag,
      "last-modified": stat.mtime.toUTCString(),
    };
    if (req.headers["if-none-match"] === etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    const ext = extname(filePath).toLowerCase();
    const acceptsGzip = /(?:^|,)\s*gzip\b/.test(req.headers["accept-encoding"] ?? "");
    let body = bytes;
    if (acceptsGzip && COMPRESSIBLE.has(ext) && bytes.length >= GZIP_MIN_BYTES) {
      body = gzipSync(bytes);
      headers["content-encoding"] = "gzip";
      headers.vary = "Accept-Encoding";
    }
    headers["content-length"] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : body);
  });
}

// Start listening (ephemeral port by default) and return a handle whose
// close() drains and cleans up; safe to call more than once.
export async function startServer(siteRoot, { port = 0, host = "127.0.0.1" } = {}) {
  const server = createSiteServer(siteRoot);
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, host, () => {
      server.removeListener("error", rejectListen);
      resolveListen();
    });
  });
  const address = server.address();
  const actualPort = typeof address === "object" && address !== null ? address.port : port;
  let closed = false;
  const close = () => {
    if (closed) return Promise.resolve();
    closed = true;
    return new Promise((resolveClose, rejectClose) => {
      server.close((err) => (err ? rejectClose(err) : resolveClose()));
      if (typeof server.closeAllConnections === "function") server.closeAllConnections();
    });
  };
  return { server, host, port: actualPort, url: `http://${host}:${actualPort}/`, close };
}

function parseCli(argv) {
  let siteDir = null;
  let port = 4173;
  let host = "127.0.0.1";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--port" || arg === "--host") {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`missing value for ${arg}`);
      i++;
      if (arg === "--port") port = Number(value);
      else host = value;
    } else if (arg.startsWith("--")) {
      throw new Error(`unknown option ${arg}`);
    } else if (!siteDir) {
      siteDir = arg;
    } else {
      throw new Error(`unexpected argument ${arg}`);
    }
  }
  if (!siteDir) throw new Error("a site directory is required");
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`invalid port ${port}`);
  return { siteDir, port, host };
}

async function main(argv) {
  let opts;
  try {
    opts = parseCli(argv);
  } catch (e) {
    console.error(`serve: ${e.message}\nusage: node tools/serve.mjs <siteDir> [--port <n>] [--host <h>]`);
    process.exit(2);
  }
  const root = resolve(opts.siteDir);
  if (!existsSync(root)) {
    console.error(`serve: site directory not found: ${root}`);
    process.exit(2);
  }
  const handle = await startServer(root, { port: opts.port, host: opts.host });
  console.log(`serve: serving ${root} at ${handle.url} (Ctrl+C to stop)`);
  const shutdown = () => {
    handle.close().then(() => process.exit(0), () => process.exit(1));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`serve: ${e.message}`);
    process.exit(1);
  });
}
