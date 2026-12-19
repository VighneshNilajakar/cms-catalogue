// Controls (Architecture.md 5.6, 8.7): search input, category select,
// availability chips and sort select. Receives only the search and
// catalogue sections (AD-27); all filtering runs through core/query.js in
// app.js — this module only reports state changes and renders counts.

import { OTHER_CATEGORY_ID, STATUSES } from "../core/contract.js";
import { clearChildren, el, listen } from "./dom.js";

// Display order (6.4): catalogue.categoryOrder, then order asc, then name.
function orderKey(id, order, depths) {
  const inOrder = depths.indexOf(id);
  return inOrder === -1 ? depths.length : inOrder;
}

function sortedIds(ids, infoById, catalogue) {
  const order = Array.isArray(catalogue.categoryOrder) ? catalogue.categoryOrder : [];
  const collator = infoById.collator;
  return [...ids].sort((a, b) => {
    const byOrder = orderKey(a, order, order) - orderKey(b, order, order);
    if (byOrder !== 0) return byOrder;
    const infoA = infoById.byId.get(a);
    const infoB = infoById.byId.get(b);
    const ordA = infoA && typeof infoA.order === "number" ? infoA.order : 0;
    const ordB = infoB && typeof infoB.order === "number" ? infoB.order : 0;
    if (ordA !== ordB) return ordA - ordB;
    const nameA = infoA ? infoA.nameText : a;
    const nameB = infoB ? infoB.nameText : b;
    const byName = collator ? collator.compare(nameA, nameB) : nameA < nameB ? -1 : nameA > nameB ? 1 : 0;
    if (byName !== 0) return byName;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

export function createControls({
  t,
  listeners,
  searchSection,
  catalogueSection,
  onSearch,
  onCategory,
  onAvailability,
  onSort,
}) {
  const root = el("div", "cms-controls");
  let debounceTimer = null;
  let destroyed = false;

  const searchLabel = el("label", "cms-search-label");
  searchLabel.appendChild(el("span", "cms-search__label", t("searchLabel")));
  const searchInput = el("input", "cms-search");
  searchInput.setAttribute("type", "search");
  searchInput.setAttribute("placeholder", t("searchPlaceholder"));
  searchInput.value = "";
  searchLabel.appendChild(searchInput);

  const categoryLabel = el("label", "cms-category-label");
  categoryLabel.appendChild(el("span", "cms-category__label", t("categoryLabel")));
  const categorySelect = el("select", "cms-category");
  categoryLabel.appendChild(categorySelect);

  const chipsWrap = el("div", "cms-chips");
  chipsWrap.setAttribute("role", "group");
  chipsWrap.setAttribute("aria-label", t("availabilityLabel"));
  const chipButtons = new Map();

  const sortLabel = el("label", "cms-sort-label");
  sortLabel.appendChild(el("span", "cms-sort__label", t("sortLabel")));
  const sortSelect = el("select", "cms-sort");
  sortLabel.appendChild(sortSelect);

  root.appendChild(searchLabel);
  root.appendChild(categoryLabel);
  root.appendChild(chipsWrap);
  root.appendChild(sortLabel);

  const debounceMs =
    searchSection && typeof searchSection.debounceMs === "number" ? searchSection.debounceMs : 130;

  listen(listeners, searchInput, "input", () => {
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (!destroyed) onSearch(searchInput.value ?? "");
    }, debounceMs);
  });

  listen(listeners, categorySelect, "change", () => {
    const value = categorySelect.value ?? "";
    onCategory(value === "" ? null : value);
  });

  listen(listeners, sortSelect, "change", () => {
    const value = sortSelect.value ?? "";
    onSort(value === "" ? null : value);
  });

  function option(value, text, disabled) {
    const node = el("option", null, text);
    node.value = value;
    node.setAttribute("value", value);
    if (disabled) {
      node.disabled = true;
      node.setAttribute("disabled", "");
    }
    return node;
  }

  function renderCategoryOptions(view) {
    // app.js passes the current category as `cat` (like q/av/sort); it was
    // destructured as `selected` here, so the select always reset to "".
    const { dataset, counts, cat: selected, catalogue, collator, orderById } = view;
    clearChildren(categorySelect);
    categorySelect.appendChild(option("", t("categoryAll"), false));
    const infoById = { byId: new Map(), collator };
    for (const [id, info] of dataset.categories.byId.entries()) {
      infoById.byId.set(id, { ...info, order: orderById.get(id) });
    }
    const countOf = (id) => counts.get(id) ?? 0;
    const tops = sortedIds(dataset.categories.topLevel, infoById, catalogue);
    for (const topId of tops) {
      const topInfo = infoById.byId.get(topId);
      const topName = topInfo ? topInfo.nameText : topId;
      const children = dataset.categories.childrenOf.get(topId) ?? [];
      if (children.length === 0) {
        const count = countOf(topId);
        categorySelect.appendChild(
          option(topId, `${topName} (${count})`, count === 0 && selected !== topId),
        );
      } else {
        const group = el("optgroup");
        group.setAttribute("label", `${topName} (${countOf(topId)})`);
        const allTop = option(
          topId,
          `All ${topName} (${countOf(topId)})`,
          countOf(topId) === 0 && selected !== topId,
        );
        group.appendChild(allTop);
        for (const childId of sortedIds(children, infoById, catalogue)) {
          const childInfo = infoById.byId.get(childId);
          const childName = childInfo ? childInfo.nameText : childId;
          const count = countOf(childId);
          group.appendChild(
            option(childId, `${childName} (${count})`, count === 0 && selected !== childId),
          );
        }
        categorySelect.appendChild(group);
      }
    }
    const hasOther = dataset.eligible.some((product) => product.categoryId === OTHER_CATEGORY_ID);
    if (hasOther) {
      const count = countOf(OTHER_CATEGORY_ID);
      categorySelect.appendChild(
        option(OTHER_CATEGORY_ID, `${t("categoryOther")} (${count})`, count === 0 && selected !== OTHER_CATEGORY_ID),
      );
    }
    categorySelect.value = selected ?? "";
  }

  function renderChips(view) {
    const { statusesPresent, av, onToggle } = view;
    const wanted = STATUSES.filter((status) => statusesPresent.has(status));
    const existing = [...chipButtons.keys()];
    const sameSet =
      existing.length === wanted.length && wanted.every((status) => existing.includes(status));
    if (sameSet) {
      for (const status of wanted) {
        const pressedNow = av === null || av.has(status);
        chipButtons.get(status).setAttribute("aria-pressed", pressedNow ? "true" : "false");
      }
      return;
    }
    clearChildren(chipsWrap);
    chipButtons.clear();
    for (const status of wanted) {
      const pressed = av === null || av.has(status);
      const button = el("button", `cms-chip cms-chip--${status}`, t(`availability.${status}`));
      button.setAttribute("type", "button");
      button.setAttribute("aria-pressed", pressed ? "true" : "false");
      listen(listeners, button, "click", () => {
        if (destroyed) return;
        onToggle(status);
      });
      chipButtons.set(status, button);
      chipsWrap.appendChild(button);
    }
  }

  function renderSortOptions(view) {
    const { q, sort, defaultSort } = view;
    clearChildren(sortSelect);
    const hasQuery = typeof q === "string" && q.trim() !== "";
    if (hasQuery) {
      sortSelect.appendChild(option("", t("sortBestMatch"), false));
    }
    sortSelect.appendChild(option("name", t("sortName"), false));
    sortSelect.appendChild(option("price_asc", t("sortPriceAsc"), false));
    sortSelect.appendChild(option("price_desc", t("sortPriceDesc"), false));
    sortSelect.value = sort ?? (hasQuery ? "" : defaultSort);
  }

  return {
    element: root,
    searchInput,
    categorySelect,
    sortSelect,
    chipButtons,
    setSearchValue(value) {
      const next = value ?? "";
      if ((searchInput.value ?? "") !== next) searchInput.value = next;
    },
    sync(view) {
      renderCategoryOptions(view);
      renderChips({
        statusesPresent: view.statusesPresent,
        av: view.av,
        onToggle: view.onToggle,
      });
      renderSortOptions(view);
      // While a search debounce is pending the input holds newer text
      // than view.q; writing view.q back would resurrect the previous
      // query when another control changes inside the debounce window.
      // The pending debounce applies the input's own value when it fires.
      if (debounceTimer === null) this.setSearchValue(view.q);
    },
    destroy() {
      destroyed = true;
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    },
  };
}

// Availability toggle rule (5.6/8.7): default all on (av null); the last
// on-chip cannot be switched off.
export function toggleAvailability(av, status) {
  const current =
    av === null || av === undefined ? new Set(STATUSES) : new Set(av);
  if (current.has(status)) {
    if (current.size <= 1) return av;
    current.delete(status);
  } else {
    current.add(status);
  }
  if (STATUSES.every((entry) => current.has(entry))) return null;
  return current;
}
