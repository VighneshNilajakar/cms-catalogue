import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { buildSiteDataset, placeholderSpecsForSite } from "../../tools/gen-data.mjs";
import { imageIdForSvg, placeholderSpec, renderPlaceholder } from "../../tools/lib/images.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const SITES = ["sunrise-kirana", "shree-stationery"];
const WIDTHS = [300, 800];

test("images: imageId follows 10.1 (first 16 hex of SHA-256(svg + profile)) and renders deterministically", async () => {
  const spec = placeholderSpec({ letter: "Z", bg: "#123456" });
  const expected = createHash("sha256").update(spec.svgText + "|profile:v1", "utf8").digest("hex").slice(0, 16);
  assert.equal(spec.id, expected);
  assert.equal(imageIdForSvg(spec.svgText), spec.id);
  assert.match(spec.id, /^[0-9a-f]{16}$/);
  const a = await renderPlaceholder(spec, 300);
  const b = await renderPlaceholder(spec, 300);
  assert.ok(a.equals(b), "same spec and width render byte-identical buffers");
  const meta = await sharp(a).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 300);
  assert.equal(meta.height, 300);
});

test("images (10.7): each demo site stores 12 square WebP placeholders at 300 and 800, ids per 10.1", async () => {
  for (const site of SITES) {
    const specs = placeholderSpecsForSite(site);
    assert.equal(specs.length, 12, `${site} placeholder spec count`);
    assert.equal(new Set(specs.map((s) => s.id)).size, 12, `${site} spec ids distinct`);
    const imgDir = join(repoRoot, "sites", site, "img");
    const files = readdirSync(imgDir).sort();
    const expectedFiles = specs.flatMap((s) => WIDTHS.map((w) => `${s.id}_${w}.webp`)).sort();
    assert.deepEqual(files, expectedFiles, `${site} img/ holds exactly one file per spec and width`);
    for (const spec of specs) {
      // Recompute the id from the SVG text alone (10.1 provenance).
      assert.equal(imageIdForSvg(spec.svgText), spec.id);
      for (const width of WIDTHS) {
        const bytes = readFileSync(join(imgDir, `${spec.id}_${width}.webp`));
        const meta = await sharp(bytes).metadata();
        assert.equal(meta.format, "webp", `${site} ${spec.id}_${width}.webp format`);
        assert.equal(meta.width, width, `${site} ${spec.id}_${width}.webp width`);
        assert.equal(meta.height, width, `${site} ${spec.id}_${width}.webp square`);
        // Rendering is deterministic on one machine. The pixels depend on the platform's SVG text
        // renderer and fonts, so committed bytes are NOT compared with a render from another
        // machine (ids come from the SVG text, never from image bytes, so no hash is affected).
        const fresh = await renderPlaceholder(spec, width);
        const again = await renderPlaceholder(spec, width);
        assert.ok(fresh.equals(again), `${site} ${spec.id}_${width}.webp renders deterministically on this machine`);
        const freshMeta = await sharp(fresh).metadata();
        assert.equal(freshMeta.format, "webp");
        assert.equal(freshMeta.width, width);
        assert.equal(freshMeta.height, width);
      }
    }
  }
});

test("images (10.7): sharing de-duplicates storage; some demo products deliberately have no image", () => {
  for (const site of SITES) {
    const dataset = buildSiteDataset(site);
    const products = dataset.catalog.products;
    const counts = new Map();
    for (const p of products) if (p.image) counts.set(p.image.id, (counts.get(p.image.id) ?? 0) + 1);
    // E-22: one image shared by five products, stored once (12 ids, 24 files).
    assert.ok([...counts.values()].some((n) => n >= 5), `${site} E-22 shared image`);
    assert.ok(counts.size >= 10, `${site} references most of the 12 placeholders (got ${counts.size})`);
    // Every referenced id is one of the generated specs (no stray ids).
    const specIds = new Set(dataset.imageSpecs.map((s) => s.id));
    for (const id of counts.keys()) assert.ok(specIds.has(id), `${site} referenced id ${id} is a generated spec`);
    // E-07: several products deliberately have no image (letter tile at runtime).
    const imageless = products.filter((p) => !p.image);
    assert.ok(imageless.length >= 5, `${site} imageless products (got ${imageless.length})`);
    // No deliberately invalid image ids in demo data (scenarios only, 10.7).
    for (const p of products) if (p.image) assert.match(p.image.id, /^[0-9a-f]{16}$/);
  }
});
