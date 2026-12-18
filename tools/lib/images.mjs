// Dummy image generation (Architecture.md 10.1, 10.7; step 3.1 core).
// Square WebP placeholders rendered with sharp from deterministic SVG text.
// imageId is the first 16 hex of SHA-256(svgText + "|profile:v1") (10.1), so
// a profile change yields new ids and immutable caching stays safe.

import { createHash } from "node:crypto";
import sharp from "sharp";

export const IMAGE_PROFILE_SUFFIX = "|profile:v1";

export function imageIdForSvg(svgText) {
  return createHash("sha256").update(svgText + IMAGE_PROFILE_SUFFIX, "utf8").digest("hex").slice(0, 16);
}

// A placeholder spec: one flat colour tile with one large initial. The SVG
// string is a pure function of letter + colours, hence byte-stable.
export function placeholderSpec({ letter, bg, fg = "#ffffff" }) {
  const svgText =
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">` +
    `<rect width="800" height="800" fill="${bg}"/>` +
    `<text x="400" y="400" font-family="sans-serif" font-size="420" font-weight="bold" ` +
    `fill="${fg}" text-anchor="middle" dominant-baseline="central">${letter}</text></svg>`;
  return { svgText, id: imageIdForSvg(svgText), letter, bg };
}

const renderCache = new Map();

// Render one spec at one width to a square WebP buffer. Cached per process
// (same machine, same sharp) so repeated generator runs in tests stay fast.
export async function renderPlaceholder(spec, width) {
  const key = `${spec.id}:${width}`;
  const cached = renderCache.get(key);
  if (cached) return cached;
  const buffer = await sharp(Buffer.from(spec.svgText, "utf8"))
    .resize(width, width)
    .webp({ quality: 80 })
    .toBuffer();
  renderCache.set(key, buffer);
  return buffer;
}

// Files for a set of specs at the given widths: Map<fileName, Buffer> with
// names `<imageId>_<width>.webp` (10.2). Duplicate specs collapse to one id.
export async function imageFilesForSpecs(specs, widths) {
  const files = new Map();
  const seen = new Set();
  for (const spec of specs) {
    if (seen.has(spec.id)) continue;
    seen.add(spec.id);
    for (const width of widths) {
      files.set(`${spec.id}_${width}.webp`, await renderPlaceholder(spec, width));
    }
  }
  return files;
}
