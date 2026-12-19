// Product cards and the list (Architecture.md 5.7, 10.4, 10.6). Receives
// only the ui section and catalogue.pageSize (AD-27) plus the validated
// images configuration. The element cache is cleared on snapshot swap.

import { buildImageSources } from "../core/images.js";
import { formatPrice } from "../core/format.js";
import { clearChildren, el, listen } from "./dom.js";

// G7 / 14.2: at most about 100 product cards are in the DOM. Show more grows
// the list by whole pages up to this many cards (a multiple of pageSize, at
// least one page); beyond that the visitor narrows the list with search,
// category or availability. One place to change if the target changes.
export const MAX_CARDS_IN_DOM = 100;

export function maxVisibleCards(pageSize) {
  return Math.max(1, Math.floor(MAX_CARDS_IN_DOM / pageSize)) * pageSize;
}

export function createCards({
  t,
  listeners,
  uiSection,
  pageSize,
  currency,
  locale,
  hrefFor,
  onOpen,
}) {
  const cache = new Map();
  const size = typeof pageSize === "number" && pageSize > 0 ? pageSize : 24;

  function placeholder(product) {
    const box = el("span", "cms-img-placeholder", "");
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", t("noImage"));
    const initial = product.nameText ? product.nameText.charAt(0).toUpperCase() : "";
    box.appendChild(el("span", "cms-img-placeholder__letter", initial));
    return box;
  }

  function imageBox(product, imagesCfg, cardIndex) {
    const box = el("div", "cms-card__img");
    const sources =
      product.image && imagesCfg ? buildImageSources(product.image.id, imagesCfg, "card") : null;
    if (sources === null) {
      box.appendChild(placeholder(product));
      return box;
    }
    const img = el("img", "cms-card__image");
    img.setAttribute("src", sources.src);
    img.setAttribute("srcset", sources.srcset);
    img.setAttribute("sizes", sources.sizes);
    img.setAttribute("width", String(sources.width));
    img.setAttribute("height", String(sources.height));
    img.setAttribute(
      "alt",
      product.image.alt ?? product.nameText,
    );
    img.setAttribute("loading", cardIndex < 4 ? "eager" : "lazy");
    img.setAttribute("decoding", "async");
    let replaced = false;
    listen(listeners, img, "error", () => {
      if (replaced) return;
      replaced = true;
      const tile = placeholder(product);
      if (img.parentNode) {
        img.parentNode.insertBefore(tile, img);
        img.remove();
      }
    });
    box.appendChild(img);
    return box;
  }

  function buildCard(product, imagesCfg, cardIndex) {
    const item = el("li", "cms-card");
    const link = el("a", "cms-card__link");
    link.setAttribute("href", hrefFor(product.id));
    listen(listeners, link, "click", (event) => {
      if (!event) return;
      const modified =
        event.ctrlKey || event.metaKey || event.shiftKey || (event.button ?? 0) > 0;
      if (modified) return;
      if (typeof event.preventDefault === "function") event.preventDefault();
      onOpen(product, link);
    });
    link.appendChild(imageBox(product, imagesCfg, cardIndex));
    if (uiSection.showBrand && product.brand) {
      link.appendChild(el("span", "cms-card__brand", product.brand));
    }
    link.appendChild(el("span", "cms-card__name", product.nameText));
    const cardAttrs = product.attrs.filter((attr) => attr.showOnCard && attr.text !== "");
    if (cardAttrs.length > 0) {
      link.appendChild(
        el("span", "cms-card__attrs", cardAttrs.map((attr) => attr.text).join(" · ")),
      );
    }
    if (uiSection.showDescriptionOnCard && product.desc) {
      link.appendChild(el("p", "cms-card__desc", product.desc));
    }
    link.appendChild(
      el(
        "span",
        "cms-card__price",
        formatPrice(product.price, product.unit, { locale, currency, strings: t }),
      ),
    );
    if (uiSection.showAvailabilityBadge) {
      const badge = el(
        "span",
        `cms-badge cms-badge--${product.status}`,
        t(`availability.${product.status}`),
      );
      link.appendChild(badge);
    }
    item.appendChild(link);
    return item;
  }

  return {
    cache,
    clearCache() {
      cache.clear();
    },
    renderInto(listEl, ordered, pages, imagesCfg) {
      clearChildren(listEl);
      const limit = Math.min(size * Math.max(1, pages || 1), maxVisibleCards(size));
      const visible = ordered.slice(0, limit);
      const fragment = globalThis.document.createDocumentFragment();
      visible.forEach((product, index) => {
        let card = cache.get(product.id);
        if (!card) {
          try {
            card = buildCard(product, imagesCfg, index);
            cache.set(product.id, card);
          } catch {
            return;
          }
        } else {
          // Cached cards keep their image choice; the first-four eager rule
          // is applied at build time only.
        }
        fragment.appendChild(card);
      });
      listEl.appendChild(fragment);
      return visible.length;
    },
    hasMore(ordered, pages) {
      const shown = size * Math.max(1, pages || 1);
      // No Show more once the card cap is reached, even if more products match.
      return shown < maxVisibleCards(size) && ordered.length > shown;
    },
  };
}

export function createShowMore({ t, listeners, onShowMore }) {
  const root = el("div", "cms-more");
  const button = el("button", "cms-more__button", t("showMore"));
  button.setAttribute("type", "button");
  listen(listeners, button, "click", () => {
    onShowMore();
  });
  root.appendChild(button);
  return {
    element: root,
    button,
    sync(hasMore) {
      if (hasMore) root.removeAttribute("hidden");
      else root.setAttribute("hidden", "");
    },
  };
}
