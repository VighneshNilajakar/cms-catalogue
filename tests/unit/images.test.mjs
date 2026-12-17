import { test } from "node:test";
import assert from "node:assert/strict";
import * as images from "../../cms/src/core/images.js";
import { buildImageSources, resolveImageUrl, validateImagesBase } from "../../cms/src/core/images.js";

const ID = "a41f9c07d2b385e6";
const CFG = { base: "/img/", ext: "webp", widths: [300, 800] };

test("images.js exports exactly validateImagesBase, resolveImageUrl, buildImageSources", () => {
  assert.deepEqual(Object.keys(images).sort(), [
    "buildImageSources",
    "resolveImageUrl",
    "validateImagesBase",
  ]);
});

test("validateImagesBase: same-origin directory paths pass unchanged", () => {
  assert.equal(validateImagesBase("/img/", [], "https://shop.example"), "/img/");
  assert.equal(validateImagesBase("/", [], null), "/");
  assert.equal(validateImagesBase("/catalogue/img/", undefined, undefined), "/catalogue/img/");
});

test("validateImagesBase: traversal, protocol-relative, relative and query bases rejected", () => {
  for (const base of [
    "//evil.com/",
    "/../x/",
    "/img/../x/",
    "img/",
    "",
    "/img/?q=1",
    "https://cdn.example.com/img/?q=1",
    "http://cdn.example.com/img/",
    42,
    null,
    undefined,
  ]) {
    assert.equal(validateImagesBase(base, ["https://cdn.example.com"], "https://shop.example"), null, String(base));
  }
});

test("validateImagesBase: https bases require an exact allow-listed origin", () => {
  const base = "https://cdn.example.com/img/";
  assert.equal(validateImagesBase(base, ["https://cdn.example.com"], null), base);
  assert.equal(validateImagesBase(base, [], null), null);
  assert.equal(validateImagesBase(base, undefined, null), null);
  assert.equal(validateImagesBase(base, ["https://other.example.com"], null), null);
  assert.equal(validateImagesBase(base, ["cdn.example.com"], null), null);
  // Port is part of the origin.
  assert.equal(
    validateImagesBase("https://cdn.example.com:8443/img/", ["https://cdn.example.com:8443"], null),
    "https://cdn.example.com:8443/img/",
  );
  assert.equal(
    validateImagesBase("https://cdn.example.com:8443/img/", ["https://cdn.example.com"], null),
    null,
  );
  // Uppercase host fails the httpsBase pattern itself.
  assert.equal(validateImagesBase("https://CDN.example.com/img/", ["https://cdn.example.com"], null), null);
});

test("validateImagesBase: absolute base on the page origin is same-origin", () => {
  const base = "https://shop.example/img/";
  assert.equal(validateImagesBase(base, [], "https://shop.example"), base);
  assert.equal(validateImagesBase(base, [], "https://other.example"), null);
});

test("resolveImageUrl builds <base><id>_<width>.webp for allow-listed widths", () => {
  assert.equal(resolveImageUrl(ID, 300, CFG), `/img/${ID}_300.webp`);
  assert.equal(resolveImageUrl(ID, 800, CFG), `/img/${ID}_800.webp`);
  assert.equal(
    resolveImageUrl(ID, 300, { base: "https://cdn.example.com/img/", ext: "webp", widths: [300] }),
    `https://cdn.example.com/img/${ID}_300.webp`,
  );
});

test("resolveImageUrl rejects bad ids, widths, ext and unvalidated bases", () => {
  assert.equal(resolveImageUrl(ID.toUpperCase(), 300, CFG), null);
  assert.equal(resolveImageUrl("abc", 300, CFG), null);
  assert.equal(resolveImageUrl(`${ID}?x=1`, 300, CFG), null);
  assert.equal(resolveImageUrl(42, 300, CFG), null);
  assert.equal(resolveImageUrl(ID, 301, CFG), null);
  assert.equal(resolveImageUrl(ID, "300", CFG), null);
  assert.equal(resolveImageUrl(ID, 300.5, CFG), null);
  assert.equal(resolveImageUrl(ID, 300, null), null);
  assert.equal(resolveImageUrl(ID, 300, { base: null, ext: "webp", widths: [300] }), null);
  assert.equal(resolveImageUrl(ID, 300, { base: "/img/", ext: "png", widths: [300] }), null);
  assert.equal(resolveImageUrl(ID, 300, { base: "//evil.com/", ext: "webp", widths: [300] }), null);
  assert.equal(resolveImageUrl(ID, 300, { base: "/img/?q=1", ext: "webp", widths: [300] }), null);
  assert.equal(resolveImageUrl(ID, 300, { base: "/img/", ext: "webp", widths: "300" }), null);
});

test("buildImageSources: card uses smallest width, dialog the largest, square dims", () => {
  const cfg = { base: "/img/", ext: "webp", widths: [800, 300] };
  const card = buildImageSources(ID, cfg, "card");
  assert.deepEqual(card, {
    src: `/img/${ID}_300.webp`,
    srcset: `/img/${ID}_300.webp 300w, /img/${ID}_800.webp 800w`,
    sizes: "(max-width: 480px) 50vw, 220px",
    width: 300,
    height: 300,
  });
  const dialog = buildImageSources(ID, cfg, "dialog");
  assert.equal(dialog.src, `/img/${ID}_800.webp`);
  assert.equal(dialog.width, 800);
  assert.equal(dialog.height, 800);
  assert.equal(dialog.sizes, "(max-width: 600px) 90vw, 480px");
  assert.equal(dialog.srcset, card.srcset);
  // Sorting works on a copy; the caller's widths order is untouched.
  assert.deepEqual(cfg.widths, [800, 300]);
});

test("buildImageSources returns null when any resolution fails", () => {
  assert.equal(buildImageSources(ID.toUpperCase(), CFG, "card"), null);
  assert.equal(buildImageSources(ID, { ...CFG, widths: [] }, "card"), null);
  assert.equal(buildImageSources(ID, { ...CFG, widths: ["300"] }, "card"), null);
  assert.equal(buildImageSources(ID, null, "card"), null);
  assert.equal(buildImageSources(ID, { ...CFG, ext: "png" }, "dialog"), null);
});
