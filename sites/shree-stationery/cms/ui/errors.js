// Fatal error panels (Architecture.md 5.8, section 13). Messages come from
// the strings table; when only BUILTIN_FALLBACK is loaded and the key is
// absent there, the exact section 13 literal is used instead of the key.

import { clearChildren, el, listen } from "./dom.js";

export const ERROR_MESSAGE_KEY = {
  E_BROWSER_UNSUPPORTED: "errorBrowser",
  E_MULTIPLE_INSTANCES: "errorMultiple",
  E_CONFIG_FETCH: "errorLoad",
  E_MANIFEST_FETCH: "errorLoad",
  E_TAXONOMY_FETCH: "errorLoad",
  E_CATALOG_FETCH: "errorLoad",
  E_STOCK_FETCH: "errorLoad",
  E_CONFIG_INVALID: "errorGeneric",
  E_MANIFEST_INVALID: "errorGeneric",
  E_TAXONOMY_INVALID: "errorGeneric",
  E_CATALOG_INVALID: "errorGeneric",
  E_STOCK_INVALID: "errorGeneric",
  E_INDEX: "errorGeneric",
  E_RENDER: "errorRender",
  E_SCHEMA_UNSUPPORTED: "errorSchema",
};

const ERROR_LITERAL = {
  E_BROWSER_UNSUPPORTED: "This catalogue needs a newer browser.",
  E_MULTIPLE_INSTANCES: "This catalogue is already shown on this page.",
  E_CONFIG_FETCH: "The catalogue could not be loaded. Please check your connection and try again.",
  E_MANIFEST_FETCH: "The catalogue could not be loaded. Please check your connection and try again.",
  E_TAXONOMY_FETCH: "The catalogue could not be loaded. Please check your connection and try again.",
  E_CATALOG_FETCH: "The catalogue could not be loaded. Please check your connection and try again.",
  E_STOCK_FETCH: "The catalogue could not be loaded. Please check your connection and try again.",
  E_CONFIG_INVALID: "The catalogue could not be loaded.",
  E_MANIFEST_INVALID: "The catalogue could not be loaded.",
  E_TAXONOMY_INVALID: "The catalogue could not be loaded.",
  E_CATALOG_INVALID: "The catalogue could not be loaded.",
  E_STOCK_INVALID: "The catalogue could not be loaded.",
  E_INDEX: "The catalogue could not be loaded.",
  E_RENDER: "Something went wrong while showing the catalogue.",
  E_SCHEMA_UNSUPPORTED: "This catalogue needs an updated version of the page.",
};

export const RETRYABLE_CODES = new Set([
  "E_CONFIG_FETCH",
  "E_MANIFEST_FETCH",
  "E_TAXONOMY_FETCH",
  "E_CATALOG_FETCH",
  "E_STOCK_FETCH",
  "E_MANIFEST_INVALID",
  "E_TAXONOMY_INVALID",
  "E_CATALOG_INVALID",
  "E_STOCK_INVALID",
  "E_INDEX",
  "E_RENDER",
]);

export function errorMessageFor(code, t) {
  const key = ERROR_MESSAGE_KEY[code] ?? "errorGeneric";
  const localized = t(key);
  if (localized !== key) return localized;
  return ERROR_LITERAL[code] ?? "The catalogue could not be loaded.";
}

export function renderErrorPanel(host, { t, code, listeners, onRetry }) {
  clearChildren(host);
  const panel = el("div", "cms-error");
  panel.setAttribute("role", "alert");
  panel.appendChild(el("p", "cms-error__message", errorMessageFor(code, t)));
  if (RETRYABLE_CODES.has(code) && typeof onRetry === "function") {
    const button = el("button", "cms-error__retry", t("tryAgain"));
    button.setAttribute("type", "button");
    listen(listeners, button, "click", () => {
      onRetry();
    });
    panel.appendChild(button);
  }
  host.appendChild(panel);
  return panel;
}

// Pre-instance fatal panel (feature check, multiple instances): moves the
// container fallback aside, shows the message, fires cms:error, and returns
// a restore function for destroy().
export function showFatalPanel(container, code, message) {
  const documentRef = globalThis.document;
  const fragment = documentRef.createDocumentFragment();
  while (container.firstChild) fragment.appendChild(container.firstChild);
  clearChildren(container);
  const panel = el("div", "cms-error");
  panel.setAttribute("role", "alert");
  panel.appendChild(el("p", "cms-error__message", message));
  container.appendChild(panel);
  try {
    container.dispatchEvent(
      new CustomEvent("cms:error", {
        detail: {
          code,
          severity: "fatal",
          phase: code === "E_MULTIPLE_INSTANCES" ? "mount" : "feature check",
          message,
          recoverable: false,
        },
        bubbles: true,
      }),
    );
  } catch {
    // Events never break mounting.
  }
  let restored = false;
  return function restoreFallback() {
    if (restored) return;
    restored = true;
    clearChildren(container);
    while (fragment.firstChild) container.appendChild(fragment.firstChild);
  };
}
