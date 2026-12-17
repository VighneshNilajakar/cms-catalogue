// Image base validation and URL resolution (Architecture.md 10.3-10.4, AD-36).
// URLs are built only from a validated base, a 16-hex image id, an allow-listed
// integer width and the constant "webp" extension. Product data never carries
// URLs or paths, so no query string or traversal can arise from data.

import { RE } from "./contract.js";

const HTTPS_ORIGIN_RE = /^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?/;

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateImagesBase(base, imageOrigins, pageOrigin) {
  try {
    if (typeof base !== "string") return null;
    if (RE.originPath.test(base)) return base;
    if (!RE.httpsBase.test(base)) return null;
    const match = HTTPS_ORIGIN_RE.exec(base);
    if (match === null) return null;
    const origin = match[0].toLowerCase();
    if (Array.isArray(imageOrigins)) {
      for (const entry of imageOrigins) {
        if (typeof entry === "string" && entry.toLowerCase() === origin) return base;
      }
    }
    if (typeof pageOrigin === "string" && pageOrigin.length > 0) {
      if (origin === pageOrigin.toLowerCase().replace(/\/+$/, "")) return base;
    }
    return null;
  } catch {
    return null;
  }
}

export function resolveImageUrl(imageId, width, imagesCfg) {
  try {
    if (!isObject(imagesCfg)) return null;
    if (typeof imagesCfg.base !== "string") return null;
    if (!RE.originPath.test(imagesCfg.base) && !RE.httpsBase.test(imagesCfg.base)) return null;
    if (typeof imageId !== "string" || !RE.imageId.test(imageId)) return null;
    if (!Number.isInteger(width)) return null;
    if (!Array.isArray(imagesCfg.widths) || !imagesCfg.widths.includes(width)) return null;
    if (imagesCfg.ext !== "webp") return null;
    return `${imagesCfg.base}${imageId}_${width}.webp`;
  } catch {
    return null;
  }
}

export function buildImageSources(imageId, imagesCfg, purpose) {
  try {
    if (!isObject(imagesCfg) || !Array.isArray(imagesCfg.widths) || imagesCfg.widths.length === 0) {
      return null;
    }
    const widths = [...imagesCfg.widths].sort((a, b) => a - b);
    const urls = widths.map((width) => resolveImageUrl(imageId, width, imagesCfg));
    if (urls.some((url) => url === null)) return null;
    const isCard = purpose === "card";
    const srcIndex = isCard ? 0 : widths.length - 1;
    const srcWidth = widths[srcIndex];
    return {
      src: urls[srcIndex],
      srcset: widths.map((width, i) => `${urls[i]} ${width}w`).join(", "),
      sizes: isCard ? "(max-width: 480px) 50vw, 220px" : "(max-width: 600px) 90vw, 480px",
      width: srcWidth,
      height: srcWidth,
    };
  } catch {
    return null;
  }
}
