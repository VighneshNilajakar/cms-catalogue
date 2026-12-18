// Loading state, freshness block, update bar and notice
// (Architecture.md 5.6, 5.8, 7.13, 9.5). Receives only the ui-section
// primitives it needs (locale, timezone) plus the strings function.

import { formatTimestamp } from "../core/freshness.js";
import { clearChildren, el, listen, setHidden } from "./dom.js";

export function createLoading({ t }) {
  const root = el("div", "cms-loading", t("loading"));
  root.setAttribute("role", "status");
  const slow = el("p", "cms-loading__slow", t("loadingSlow"));
  setHidden(slow, true);
  root.appendChild(slow);
  return {
    element: root,
    showSlow() {
      setHidden(slow, false);
    },
  };
}

export function freshnessLines(t, freshness, locale, timezone) {
  if (!freshness) {
    return { banner: null, line: t("lastUpdatedUnknown") };
  }
  const stamp =
    typeof freshness.lastSyncMs === "number" && freshness.lastSyncMs !== null
      ? formatTimestamp(freshness.lastSyncMs, locale, timezone)
      : "";
  const line =
    stamp !== "" ? t("lastUpdated", { timestamp: stamp }) : t("lastUpdatedUnknown");
  const banner =
    freshness.state === "stale" || freshness.state === "missing" || freshness.state === "invalid"
      ? t("staleBanner")
      : null;
  return { banner, line };
}

export function renderFreshness(node, { t, freshness, locale, timezone }) {
  clearChildren(node);
  const { banner, line } = freshnessLines(t, freshness, locale, timezone);
  if (banner !== null) {
    node.appendChild(el("p", "cms-freshness__banner", banner));
  }
  node.appendChild(el("p", "cms-freshness__line", line));
}

export function createFreshness() {
  const root = el("div", "cms-freshness");
  root.setAttribute("role", "status");
  return {
    element: root,
    render(view) {
      renderFreshness(root, view);
    },
  };
}

export function createUpdateBar({ t, listeners, onRefresh }) {
  const root = el("div", "cms-update-bar");
  setHidden(root, true);
  root.appendChild(el("span", "cms-update-bar__text", t("updateAvailable")));
  const button = el("button", "cms-update-bar__button", t("refresh"));
  button.setAttribute("type", "button");
  listen(listeners, button, "click", () => {
    onRefresh();
  });
  root.appendChild(button);
  return {
    element: root,
    show() {
      setHidden(root, false);
    },
    hide() {
      setHidden(root, true);
    },
    isVisible() {
      return root.getAttribute("hidden") === null;
    },
  };
}

export function createNotice({ t }) {
  const root = el("div", "cms-notice");
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");
  setHidden(root, true);
  root.appendChild(el("p", "cms-notice__text", t("refreshFailed")));
  return {
    element: root,
    show() {
      setHidden(root, false);
    },
    hide() {
      setHidden(root, true);
    },
  };
}
