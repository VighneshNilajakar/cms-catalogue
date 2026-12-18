// The catalogue shell structure (Architecture.md 5.6), built once per
// ready state. Controls, summary and dialog host slots are filled by
// app.js from the controls/cards/dialog modules.

import { el } from "./dom.js";

export function createShell() {
  const root = el("div", "cms-app");

  const freshness = el("div", "cms-freshness");
  freshness.setAttribute("role", "status");

  const updateBar = el("div", "cms-update-bar");
  updateBar.setAttribute("hidden", "");

  const controlsSlot = el("div", "cms-controls-slot");

  const summary = el("div", "cms-summary");
  summary.setAttribute("aria-live", "polite");
  summary.setAttribute("tabindex", "-1");

  const notice = el("div", "cms-notice");
  notice.setAttribute("role", "status");
  notice.setAttribute("aria-live", "polite");
  notice.setAttribute("hidden", "");

  const grid = el("ul", "cms-grid");

  const moreSlot = el("div", "cms-more-slot");

  const dialogHost = el("div", "cms-dialog-host");

  root.appendChild(freshness);
  root.appendChild(updateBar);
  root.appendChild(controlsSlot);
  root.appendChild(summary);
  root.appendChild(notice);
  root.appendChild(grid);
  root.appendChild(moreSlot);
  root.appendChild(dialogHost);

  return {
    element: root,
    freshness,
    updateBar,
    controlsSlot,
    summary,
    notice,
    grid,
    moreSlot,
    dialogHost,
  };
}
