// Product detail dialog (Architecture.md 5.9, 12.8, AD-45, AD-56): native
// <dialog> with showModal() when available, otherwise a div[role=dialog]
// fallback with the same roles, focus trap, Esc and backdrop behaviour.
// Interface: createDialog(ctx) -> { open(product, triggerEl), close(),
// isOpen(), destroy() }. URL/history effects are reported through
// ctx.onClose(reason) and wired in app.js (step 4.6).

import { buildImageSources } from "../core/images.js";
import { formatPrice } from "../core/format.js";
import { freshnessLines } from "./banner.js";
import { clearChildren, el, listen } from "./dom.js";

const TITLE_ID = "cms-dialog-title";

function walk(node, visit) {
  visit(node);
  const children = node.childNodes ?? node.children ?? [];
  for (const child of children) walk(child, visit);
}

function focusablesWithin(root) {
  const found = [];
  walk(root, (node) => {
    if (node === root) return;
    const tag = node.tagName ?? "";
    if (tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "SELECT") {
      found.push(node);
    } else if (
      typeof node.getAttribute === "function" &&
      node.getAttribute("tabindex") !== null &&
      node.getAttribute("tabindex") !== "-1"
    ) {
      found.push(node);
    }
  });
  return found;
}

export function createDialog(ctx) {
  const documentRef = globalThis.document;
  const host = ctx.host;
  const probe = documentRef.createElement("dialog");
  const native = typeof probe.showModal === "function";

  let dialogEl = null;
  let backdropEl = null;
  let contentEl = null;
  let headingEl = null;
  let openState = false;
  let triggerEl = null;
  let destroyed = false;

  if (native) {
    dialogEl = probe;
    dialogEl.setAttribute("class", "cms-dialog");
    dialogEl.setAttribute("aria-labelledby", TITLE_ID);
    contentEl = dialogEl;
    host.appendChild(dialogEl);
  } else {
    backdropEl = el("div", "cms-dialog-backdrop");
    backdropEl.setAttribute("hidden", "");
    dialogEl = el("div", "cms-dialog cms-dialog--fallback");
    dialogEl.setAttribute("role", "dialog");
    dialogEl.setAttribute("aria-modal", "true");
    dialogEl.setAttribute("aria-labelledby", TITLE_ID);
    contentEl = dialogEl;
    backdropEl.appendChild(dialogEl);
    host.appendChild(backdropEl);
  }

  function placeholder(product) {
    const box = el("span", "cms-img-placeholder", "");
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", ctx.t("noImage"));
    const initial = product.nameText ? product.nameText.charAt(0).toUpperCase() : "";
    box.appendChild(el("span", "cms-img-placeholder__letter", initial));
    return box;
  }

  function buildContent(product, view) {
    clearChildren(contentEl);
    const title = el("h2", "cms-dialog__title", product.nameText);
    title.setAttribute("id", TITLE_ID);
    title.setAttribute("tabindex", "-1");
    headingEl = title;
    contentEl.appendChild(title);

    const sources =
      product.image && view.imagesCfg
        ? buildImageSources(product.image.id, view.imagesCfg, "dialog")
        : null;
    if (sources !== null) {
      const img = el("img", "cms-dialog__image");
      img.setAttribute("src", sources.src);
      img.setAttribute("srcset", sources.srcset);
      img.setAttribute("sizes", sources.sizes);
      img.setAttribute("width", String(sources.width));
      img.setAttribute("height", String(sources.height));
      img.setAttribute("alt", product.image.alt ?? product.nameText);
      img.setAttribute("loading", "eager");
      img.setAttribute("decoding", "async");
      let replaced = false;
      listen(ctx.listeners, img, "error", () => {
        if (replaced) return;
        replaced = true;
        const tile = placeholder(product);
        if (img.parentNode) {
          img.parentNode.insertBefore(tile, img);
          img.remove();
        }
      });
      contentEl.appendChild(img);
    } else {
      contentEl.appendChild(placeholder(product));
    }

    if (ctx.uiSection.showBrand && product.brand) {
      contentEl.appendChild(el("p", "cms-dialog__brand", product.brand));
    }
    if (product.desc) {
      contentEl.appendChild(el("p", "cms-dialog__desc", product.desc));
    }

    const visibleAttrs = product.attrs.filter((attr) => {
      if (attr.text === "") return false;
      const declared = view.declaredKeys ? view.declaredKeys.has(attr.key) : attr.label !== attr.key;
      return declared || ctx.uiSection.showUndeclaredAttrs;
    });
    if (visibleAttrs.length > 0) {
      const list = el("ul", "cms-dialog__attrs");
      for (const attr of visibleAttrs) {
        list.appendChild(el("li", "cms-dialog__attr", `${attr.label}: ${attr.text}`));
      }
      contentEl.appendChild(list);
    }

    contentEl.appendChild(
      el(
        "p",
        "cms-dialog__price",
        formatPrice(product.price, product.unit, {
          locale: view.locale,
          currency: view.currency,
          strings: ctx.t,
        }),
      ),
    );
    contentEl.appendChild(
      el("span", `cms-badge cms-badge--${product.status}`, ctx.t(`availability.${product.status}`)),
    );

    const lines = freshnessLines(ctx.t, view.freshness, view.locale, view.timezone);
    const freshnessEl = el("p", "cms-dialog__freshness", lines.line);
    contentEl.appendChild(freshnessEl);
    if (lines.banner !== null) {
      contentEl.appendChild(el("p", "cms-dialog__banner", lines.banner));
    }

    const closeButton = el("button", "cms-dialog__close", ctx.t("close"));
    closeButton.setAttribute("type", "button");
    listen(ctx.listeners, closeButton, "click", () => {
      closeWith("control");
    });
    contentEl.appendChild(closeButton);
  }

  function lockScroll() {
    if (!ctx.lockPageScroll) return;
    try {
      documentRef.documentElement.classList.add("cms-modal-open");
    } catch {
      // Ignored.
    }
  }

  function unlockScroll() {
    try {
      documentRef.documentElement.classList.remove("cms-modal-open");
    } catch {
      // Ignored.
    }
  }

  function restoreFocus() {
    try {
      if (triggerEl && triggerEl.isConnected) {
        triggerEl.focus();
        return;
      }
    } catch {
      // Fall through to the fallback target.
    }
    try {
      const fallback = typeof ctx.getFallbackFocus === "function" ? ctx.getFallbackFocus() : null;
      if (fallback && typeof fallback.focus === "function") fallback.focus();
    } catch {
      // Ignored.
    }
  }

  function finishClose(reason) {
    if (!openState) return;
    openState = false;
    unlockScroll();
    restoreFocus();
    triggerEl = null;
    if (typeof ctx.onClose === "function") ctx.onClose(reason);
  }

  let pendingReason = "control";

  function closeWith(reason) {
    if (destroyed) return;
    if (native) {
      if (dialogEl.open) {
        // The native close event runs finishClose; remember the reason via
        // a one-shot field read there. Esc/backdrop land here too.
        pendingReason = reason;
        try {
          dialogEl.close();
        } catch {
          finishClose(reason);
        }
      } else {
        finishClose(reason);
      }
    } else {
      if (!openState) return;
      backdropEl.setAttribute("hidden", "");
      finishClose(reason);
    }
  }

  function trapTab(event) {
    if (!openState || !event || event.key !== "Tab") return;
    const items = focusablesWithin(dialogEl);
    const heading = headingEl;
    const cycle = heading ? [heading, ...items] : items;
    if (cycle.length === 0) return;
    const active = documentRef.activeElement;
    const index = cycle.indexOf(active);
    const last = cycle[cycle.length - 1];
    const first = cycle[0];
    if (event.shiftKey) {
      if (index <= 0) {
        event.preventDefault();
        last.focus();
      }
    } else if (index === cycle.length - 1 || index === -1) {
      event.preventDefault();
      first.focus();
    }
  }

  if (native) {
    listen(ctx.listeners, dialogEl, "close", () => {
      // A close event queued by an earlier close() can be delivered after
      // the dialog was reopened (Back closes, Forward reopens within one
      // task slice). A genuine close arrives while the dialog is closed;
      // if it is open again the event is stale and must not finish the
      // new opening.
      if (dialogEl.open) return;
      finishClose(pendingReason);
    });
    listen(ctx.listeners, dialogEl, "click", (event) => {
      if (event && event.target === dialogEl) closeWith("control");
    });
  } else {
    listen(ctx.listeners, dialogEl, "keydown", trapTab);
    listen(ctx.listeners, backdropEl, "click", (event) => {
      if (event && event.target === backdropEl) closeWith("control");
    });
  }
  if (!native) {
    // Native modal dialogs trap Tab and handle Esc themselves; only the
    // fallback needs manual Esc handling (Tab trap is registered above).
    listen(ctx.listeners, dialogEl, "keydown", (event) => {
      if (event && event.key === "Escape") closeWith("control");
    });
  }

  function open(product, trigger) {
    if (destroyed || !product) return false;
    const view = typeof ctx.getView === "function" ? ctx.getView(product) : {};
    buildContent(product, view ?? {});
    triggerEl = trigger ?? null;
    const wasOpen = openState;
    openState = true;
    lockScroll();
    if (native) {
      if (!dialogEl.open) {
        try {
          dialogEl.showModal();
        } catch {
          // Already open (swap case) or unsupported at runtime: fall back
          // to the open attribute so content still shows.
          try {
            dialogEl.setAttribute("open", "");
          } catch {
            // Ignored.
          }
        }
      }
    } else {
      backdropEl.removeAttribute("hidden");
    }
    try {
      if (headingEl && typeof headingEl.focus === "function") headingEl.focus();
    } catch {
      // Ignored.
    }
    void wasOpen;
    return true;
  }

  function isOpen() {
    if (native) return Boolean(dialogEl.open);
    return openState && backdropEl.getAttribute("hidden") === null;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (native && dialogEl.open) {
      try {
        dialogEl.close();
      } catch {
        // finishClose below still runs via unlock.
      }
    }
    openState = false;
    unlockScroll();
    try {
      if (native) dialogEl.remove();
      else backdropEl.remove();
    } catch {
      // Ignored.
    }
  }

  return { open, close: closeWith, isOpen, destroy };
}
