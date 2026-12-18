// Public entry (Architecture.md 2.3, 5.1): feature detection, the
// single-instance registry, and the strings URL derived from
// import.meta.url. Contains no lifecycle logic of its own (app.js owns it)
// and never throws or rejects to the host.

import { ERROR_CODES } from "./core/contract.js";
import { createInstance, showFatalPanel } from "./app.js";

// Must equal cms/VERSION (parity-tested); the runtime cannot read that file.
const CMS_VERSION = "1.0.0";

let active = null; // { container, handle, restore }

function dummyHandle(restore) {
  let destroyed = false;
  return {
    version: CMS_VERSION,
    refresh: () => Promise.resolve(false),
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      if (typeof restore === "function") {
        try {
          restore();
        } catch {
          // Ignored.
        }
      }
    },
  };
}

function missingFeatures(env) {
  const missing = [];
  const source = env ?? {};
  if (typeof source.fetch !== "function") missing.push("fetch");
  if (typeof source.Promise !== "function") missing.push("Promise");
  if (typeof source.Map !== "function") missing.push("Map");
  if (typeof source.Set !== "function") missing.push("Set");
  if (typeof source.URL !== "function") missing.push("URL");
  if (typeof source.URLSearchParams !== "function") missing.push("URLSearchParams");
  if (typeof source.AbortController !== "function") missing.push("AbortController");
  if (!source.history || typeof source.history.pushState !== "function") missing.push("history.pushState");
  try {
    if (typeof Intl.NumberFormat !== "function") missing.push("Intl.NumberFormat");
  } catch {
    missing.push("Intl.NumberFormat");
  }
  try {
    if (typeof Intl.DateTimeFormat !== "function") missing.push("Intl.DateTimeFormat");
  } catch {
    missing.push("Intl.DateTimeFormat");
  }
  try {
    if (typeof Intl.Collator !== "function") missing.push("Intl.Collator");
  } catch {
    missing.push("Intl.Collator");
  }
  if (typeof "".normalize !== "function") missing.push("String.prototype.normalize");
  return missing;
}

export async function mountCatalogue(container, options) {
  try {
    if (
      !container ||
      typeof container.appendChild !== "function" ||
      typeof container.dispatchEvent !== "function"
    ) {
      return dummyHandle(null);
    }
    const opts = options && typeof options === "object" ? options : {};
    const configUrl =
      typeof opts.configUrl === "string" && opts.configUrl !== ""
        ? opts.configUrl
        : "/config/site.config.json";

    if (active && active.container === container) {
      const previous = active;
      active = null;
      try {
        previous.handle.destroy();
      } catch {
        // Ignored; mounting anew proceeds regardless.
      }
    } else if (active) {
      let restore = null;
      try {
        // Exact section 13 wording; not in BUILTIN_FALLBACK (17.2 subset).
        restore = showFatalPanel(
          container,
          ERROR_CODES.MULTIPLE_INSTANCES,
          "This catalogue is already shown on this page.",
        );
      } catch {
        restore = null;
      }
      return dummyHandle(restore);
    }

    if (missingFeatures(globalThis).length > 0) {
      let restore = null;
      try {
        restore = showFatalPanel(
          container,
          ERROR_CODES.BROWSER_UNSUPPORTED,
          "This catalogue needs a newer browser.",
        );
      } catch {
        restore = null;
      }
      return dummyHandle(restore);
    }

    const stringsUrl = new URL("./i18n/en.json", import.meta.url).href;
    const entry = { container, handle: null, restore: null };
    active = entry;
    const created = createInstance(container, {
      configUrl,
      stringsUrl,
      version: CMS_VERSION,
      onDestroy: () => {
        if (active === entry) active = null;
      },
    });
    entry.handle = created.handle;
    await created.done;
    return created.handle;
  } catch {
    return dummyHandle(null);
  }
}
