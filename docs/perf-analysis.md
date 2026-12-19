# Phase 7 performance analysis (architect review)

Status: findings for Gate G7. Nothing here is applied. These are **architect probe figures**, not results: they come from the architect's Linux Chromium with the same CDP profile as P4, single machine, 3 runs, and are used only to locate causes. The measured results are in `docs/perf-results.md`.

## Summary of the 10 misses

| Miss | Cause found | Where the cost sits |
| --- | --- | --- |
| CLS 0.14 (all sizes) | Host content below the catalogue moves when the loading text is replaced by 24 cards. No element owned by the CMS shifts (layout-shift sources were only the host's `#contact` and `#catalogue-second` sections). | Host page layout, not image boxes |
| Longest task during index, 153 / 180 / 328 ms | One unbroken main-thread task starts when the three data files finish downloading and runs through JSON parse, guards, dataset build, the first index chunk and, at s500, the first render. | Not the chunked `addAll` itself |
| Render 152.8 ms (P4) and 269.6 ms (P6) at s10000 | First query over 10,000 eligible products (copy, category counts, name sort with `Intl.Collator`) plus 24 cards. Render time grows with dataset size (53 / 83 / 153 ms). | `runQuery` on first render |
| Render 157.8 ms (P6) at s5000 | Same cause, smaller. | `runQuery` on first render |
| Payload 68,987 B gzip vs 60,000 B target | MiniSearch is 18,281 B of it. The measured sum also counts `FILES.sha256`, `VERSION`, `.gitkeep` files (about 1.3 KB gzip) that are not code. Still over target without them. Under the 80,000 B hard limit. | Vendored MiniSearch plus own code |

## CLS: evidence

- Test host page (`tests/browser/host.html`), P4: two shifts, 0.0104 at mount start (fallback text replaced by loading text, siblings move 34 px) and 0.1314 at first render (siblings move out of the viewport). Sources: host `SECTION#contact` and `SECTION#catalogue-second` only.
- Real demo site `sites/sunrise-kirana`, P4, normal page load: CLS 0 (catalogue is below the fold, so nothing visible moves).
- Same demo site when the visitor jumps to `#catalogue` before the data arrives (the hero button does this): CLS 0.86 (sources: `#about`, `#contact` sections).
- Same demo site with a host-side rule `#catalogue { min-height: 100vh }` added: CLS 0 in both cases.

Conclusion: the CMS's own elements do not shift. The shift is the host reserving no space for a container whose content grows from one line to a full page. This is a host-integration issue that the CMS can document, and that the demo sites can fix in their own CSS.

## Long task: evidence

Architect probe, P4, longest task after `cms:data-fetched` (3 runs):

| Dataset | Current | With a `setTimeout(0)` yield between guards, dataset build and index start |
| --- | --- | --- |
| s500 | 136–164 ms (one task) | 112–126 ms (one task) |
| s10000 | 202–274 ms (one task) | 209–230 ms; the earlier work splits into tasks of about 57–77 ms, the last task (about 210 ms) is the first render |

Node timings (unthrottled, warm): guards 18 ms, dataset build 30 ms, each 500-document index chunk about 3 ms at s10000. The index chunks are not the problem. The harness window `cms:parsed → cms:index-ready` also contains guards, dataset build and, at s500, the render, which is why the named longest-task budget fails even where `index ms` passes.

## Options for Gate G7 (all need your decision; 14.5)

1. **Accept and record.** Targets missed, reasons understood, real-device checklist decides later. No code change.
2. **Host-side CLS fix (recommended).** Add a `min-height` rule for the catalogue container in the two demo sites' `site.css`, add the same to the test host page, and document the rule for hosts in the integration guide written in Phase 8. No change to `cms/src`. Re-measure CLS.
3. **Yield between stages (low risk).** One `setTimeout(0)` yield between guards, dataset build and index start in `cms/src/app.js`. Cuts the early block into tasks of about 60–75 ms at s10000. Adds about 4 timer round trips (a few ms). Does not fix the first-render task.
4. **Cheaper first render.** Avoid sorting all eligible products for the default view, or cache the default order built during the dataset stage. Fixes the s5000 and s10000 render misses; changes `core/query.js` or `core/dataset.js`, so it needs the unit tests of 8.7 to stay green.
5. **D-16 contingencies** (deferred search enablement, slim search file, precomputed index, split catalogue). Not justified by these numbers: download, parse, index, search and filter all pass.
6. **Payload.** The only large item is MiniSearch (18.3 KB gzip). Options: change the target (it is a documented target with an 80 KB hard limit), or drop the non-code files from the measured sum. A slimmer search library is D-16 territory.

## Measurement gaps in the Phase 7 harness

- **T-PERF-DOM** counts cards at mount only (24). The spec asks for a count after scrolling and Show more. By the rendering policy in section 5 and `cms/src/app.js` (`instance.ui.pages += 1`), `Show more` has no page cap, so the DOM grows by 24 cards per click (120 after five clicks, up to the full result set). The `≤ ~100` target is therefore not measured, and not guaranteed by design. Decision needed: cap pages, or reword the target.
- **T-PERF-CLS** observes load only. The spec asks for load and one search.
- Neither gap changes a reported verdict above. Both should be closed before the numbers are used for a final decision.

## G7 decisions applied (2026-12-19)

Approved by the user: host-side CLS reserve, yields between load stages, cached default order, card cap. Payload miss accepted and recorded (68,987 B gzip vs 60,000 B target; hard limit 80,000 B not exceeded).

- Host CLS reserve: `is-loading` class and `min-height: 100vh` in both demo sites and the test host page; removed on `cms:ready` / `cms:error` / 20 s. Architect probe on the demo site at P4: CLS 0 (was 0.86 when jumping to `#catalogue` early).
- Stage yields: `yieldToEventLoop()` (MessageChannel, `setTimeout` fallback) after data download, after guards, after dataset build, after ordering, and before the first render. Architect probe at P4: longest task after data fetch s500 136-164 ms to 56-58 ms; s10000 202-274 ms to 107-153 ms.
- Cached default order: with no text query, `runQuery` sorts eligible products once per dataset, locale and sort and filters the sorted list; `app.js` primes the default order in its own task before the index build. Tests: `tests/unit/query-order-cache.test.mjs`.
- Card cap: `MAX_CARDS_IN_DOM = 100` in `cms/src/ui/cards.js`; with page size 24 the list stops at 96 cards and Show more is hidden. No new string was added (the string set is fixed by 17.2), so there is no "limit reached" message; the result count still shows every match. Tests: `tests/unit/cards-cap.test.mjs`, `T-DOM-CAP` in `tests/browser/limits.test.mjs`.

Re-run `npm run test:perf` on the Windows machine to replace the architect probe figures with measured results, then update `docs/perf-results.md`.
