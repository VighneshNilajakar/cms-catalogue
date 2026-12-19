# AC traceability (Architecture.md 14.6)

Mapping of AC-01..AC-36 to the tests that cover them, from step 6.9
(2026-12-19). Criterion wordings are in Architecture.md 14.6; this file
lists short titles only. Test counts were measured the same day:
`npm test` 344 pass / 0 fail, `lint:source` OK, `lint:css` OK.

Statuses:

- **Covered** — a named passing test asserts the criterion.
- **Covered with limitation** — the criterion is asserted at the scopes
  named in the note; the remainder is stated, not silently claimed.
- **Gap** — no passing test; the reason is given (manual step by the
  user, a later phase by design, or not triggerable in this harness).

## Acceptance criteria

| AC | Short title | Tests (file — test names) | Status |
|---|---|---|---|
| AC-01 | Mount renders on both demo sites, no console errors | `tests/browser/mount.test.mjs` — T-MOUNT (console/page-error clean assertions on sunrise-kirana); `tests/browser/deploy-root.test.mjs` — T-DEPLOY-ROOT (cards render on both sites, both origins); `tests/browser/isolation.test.mjs` — T-ISO-* (both sites load) | Covered with limitation: console-error cleanliness is asserted on sunrise-kirana; shree-stationery renders and interacts in tests but has no dedicated console-error assertion (same CMS code path) |
| AC-02 | Mounting never rejects/throws in any scenario | `tests/browser/failure-modes.test.mjs` (all config/manifest/data/image/invalid scenarios assert `__cmsError === null` and no pageerror), `tests/browser/freshness-ui.test.mjs` (fresh/stale/exactly-36h/36h-plus-1min/timestamp-*), `tests/browser/behaviour.test.mjs` (empty-catalogue), `tests/browser/refresh.test.mjs` (version-change, manifest-only-update); `tests/integration/app.test.mjs`, `tests/integration/loader.test.mjs` | Covered: all 28 scenario roots of 14.8 are loaded in Chromium across these files, each asserting no throw/rejection |
| AC-03 | Only valid+stocked+supported-status products shown | `tests/unit/dataset.test.mjs` (visibility matrix), `tests/unit/guards.test.mjs` (G-08..G-11); `tests/browser/failure-modes.test.mjs` — F-16/17/18 (invalid-records: bad status/price excluded) | Covered |
| AC-04 | No quantity in data, DOM, index or console | `tests/unit/dataset.test.mjs` + `tests/unit/guards.test.mjs` (qty never copied), `tests/unit/search.test.mjs` (hits carry only id+score), `tests/unit/invalid-fixtures.test.mjs` (`stock-qty-present` rejected); whitelist rendering in `tests/integration/ui.test.mjs`; aggregated diagnostics (no per-product console data) in `tests/browser/failure-modes.test.mjs` | Covered |
| AC-05 | In-memory MiniSearch search, never DOM, no network per keystroke | `tests/browser/behaviour.test.mjs` — T-SEARCH-UI (zero requests while typing and while searching); `tests/unit/search.test.mjs`; `tests/unit/architecture.test.mjs` — T-ARCH R2 (only `core/search.js` imports the vendored library) | Covered |
| AC-06 | Golden search behaviours (8.6) | `tests/unit/search.test.mjs` — T-NORM, T-TOKEN, T-SEARCH golden suite, query cap | Covered |
| AC-07 | Category AND search; zero-result hint | `tests/unit/query.test.mjs` — T-FILTER; `tests/browser/behaviour.test.mjs` — T-FILTER (parent aggregation + `Search all categories`) | Covered |
| AC-08 | Availability chips for present statuses only | `tests/unit/query.test.mjs` (`statusesPresent`); `tests/browser/behaviour.test.mjs` (chip toggle), `tests/browser/accessibility.test.mjs` (keyboard chip toggle) | Covered |
| AC-09 | Deterministic score/name/id ordering | `tests/unit/search.test.mjs` — T-RANK; `tests/unit/query.test.mjs` — T-SORT; `tests/browser/behaviour.test.mjs` — T-SEARCH-UI/T-SORT (DOM order equals Node `runQuery`) | Covered |
| AC-10 | URL state per section 12 | `tests/unit/state.test.mjs` — T-URL-* (incl. HIST-1/3/4 function level); `tests/integration/url-history.test.mjs`; `tests/browser/url-history.test.mjs` — T-URL-BROWSER | Covered |
| AC-11 | Stale banner exact text, iff stale/missing/invalid; 36 h boundary | `tests/unit/freshness.test.mjs` — T-FRESH-* (every 9.7 row); `tests/unit/i18n-en.test.mjs` (exact string); `tests/browser/freshness-ui.test.mjs` — T-FRESH-UI (every 9.7 row under Playwright clock + timestamp scenarios + dialog banner) | Covered |
| AC-12 | No shipped string implies shop closure | `tests/unit/i18n-en.test.mjs` — scan of `en.json` keys/values for closed/closure/holiday/shut; exact rendered texts asserted in `tests/browser/freshness-ui.test.mjs` (banner) and `tests/browser/behaviour.test.mjs` (empty state) | Covered with limitation: the automated scan covers `en.json` only; there is no scan of fixture text or of the full rendered DOM (rendered strings all originate from `en.json` or the exact section-13 literals asserted in `tests/browser/failure-modes.test.mjs`) |
| AC-13 | Failed refresh leaves previous snapshot identical | `tests/integration/app.test.mjs` — T-REFRESH-*; `tests/browser/refresh.test.mjs` (alt catalogue aborted: list, names and search unchanged); `tests/browser/failure-modes.test.mjs` — F-23 | Covered |
| AC-14 | Manifest-only update changes freshness only | `tests/integration/app.test.mjs` — T-REFRESH (manifest-only); `tests/browser/refresh.test.mjs` (visibility check: line changes, no bar, zero data refetches) | Covered |
| AC-15 | datasetVersion change shows update bar; Refresh swaps atomically, state kept | `tests/integration/app.test.mjs` — T-REFRESH-*; `tests/browser/refresh.test.mjs` (bar on visibility check, no auto-swap, swap keeps category) | Covered |
| AC-16 | Configuration contract | `tests/unit/config.test.mjs` — T-CONFIG-*; `tests/browser/failure-modes.test.mjs` — F-04/F-05/F-06/F-07 (panels, no dataset requested on mandatory failure) | Covered |
| AC-17 | No shard/progressive-load mechanism | `tests/unit/architecture.test.mjs` — T-ARCH R7 | Covered with limitation: R7 scans `cms/src` (vendored file exempt), `schemas`, `fixtures`, `sites`; documentation is not scanned, so the deferral-note exception there is unenforced by test (carried limitation from Phase 2) |
| AC-18 | Initial data failure: no catalogue, failure panel | `tests/integration/loader.test.mjs` — T-LOAD-*; `tests/browser/failure-modes.test.mjs` — F-12/F-13/F-14 (panel + zero cards per file) | Covered |
| AC-19 | 10,000 loads/searches/renders; 10,001 rejected | `tests/browser/limits.test.mjs` — T-LIMIT-10000; `tests/integration/gen-perf.test.mjs` (s10001 CR-05, nothing published); `tests/unit/valid-fixtures.test.mjs` (10,000 validates) | Covered |
| AC-20 | Image URL construction only from validated parts | `tests/unit/images.test.mjs` — T-IMG-*; `tests/browser/failure-modes.test.mjs` — F-20 (invalid base resolves zero image URLs) | Covered |
| AC-21 | Failed/missing image shows letter tile, no extra request | `tests/browser/behaviour.test.mjs` — T-IMAGE-FALLBACK (imageless tile; failed load replaced once, at most one request per image URL); `tests/browser/failure-modes.test.mjs` — F-19/F-20 | Covered |
| AC-22 | Price formatting without rounding; invalid price ineligible | `tests/unit/format.test.mjs` — T-PRICE (exhaustive cents); `tests/unit/guards.test.mjs`, `tests/unit/dataset.test.mjs`; `tests/browser/failure-modes.test.mjs` — F-17 (bad-price product hidden) | Covered |
| AC-23 | CSS lint passes; T-ISO-1..5 on both sites | `npm run lint:css` (`tests/integration/lint-css.test.mjs` self-tests); `tests/browser/isolation.test.mjs` — T-ISO-1..5 on both demo sites | Covered |
| AC-24 | `destroy()` leaves nothing behind; URL per 12.7 | `tests/browser/mount.test.mjs` — T-MOUNT (fallback restored, CMS nodes gone); `tests/browser/url-history.test.mjs` (destroy entry/param behaviour, idempotent); `tests/integration/ui.test.mjs` (listeners/timers removed), `tests/integration/app.test.mjs` | Covered |
| AC-25 | Every triggerable section-13 row has a test; nothing throws | `tests/browser/failure-modes.test.mjs` (F-01, F-03..F-21 triggerable set, F-23..F-26, F-29 via dialog file, F-30, F-31, plus F-32's observable effect via the 9.7 future row); see the F-row appendix below | Covered with gaps: F-02, F-22, F-27, F-28 cannot be triggered in Chromium (appendix) |
| AC-26 | ES2020/no banned APIs; feature check; manual device checklist | `tests/integration/lint-source.test.mjs` (T-COMPAT lint part), `tests/unit/architecture.test.mjs`; `tests/integration/app.test.mjs` — F-01 stubbed-globals; `tests/browser/failure-modes.test.mjs` — F-01 (fetch removed) | Gap (manual part): the oldest-device checklist execution is manual (`docs/device-checklist.md`, written in Phase 7, run by the user) |
| AC-27 | Dependency pin, vendored file, provenance, same-origin only | `tests/integration/vendor-lib.test.mjs` — T-MINISEARCH/T-DEPS; `tests/integration/vendor.test.mjs` — T-VENDOR (`FILES.sha256` coverage); `tests/browser/deploy-root.test.mjs` (network log: same-origin only) | Covered |
| AC-28 | Validator fixtures valid/invalid per rule | `tests/integration/validate.test.mjs` — T-VALIDATE-*; `tests/unit/valid-fixtures.test.mjs`, `tests/unit/invalid-fixtures.test.mjs`, `tests/unit/schemas.test.mjs` | Covered |
| AC-29 | Root deployment on two origins + manual Pages checklist | `tests/browser/deploy-root.test.mjs` — T-DEPLOY-ROOT (automated part) | Gap (manual part): real GitHub Pages/custom-domain checklist (`docs/deploy-check.md`, Phase 8) is manual and pending the user |
| AC-30 | Keyboard-only operation; contrast >= 4.5:1 | `tests/browser/accessibility.test.mjs` — T-A11Y (keyboard-only run, trap, aria, focus outline; both-themes contrast); `tests/unit/contrast.test.mjs` (anchor values); `tools/lib/contrast.mjs` | Covered |
| AC-31 | Performance measured vs 14.2 budgets | `tools/perf-run.mjs` (`npm run test:perf`), `docs/perf-results.md`, `docs/perf-analysis.md` | Covered by measurement and report (Phase 7). 10 misses reported, not applied; decision is Gate G7 (user). Measurement gaps: T-PERF-DOM measured at mount only (24), not after Show more; T-PERF-CLS measured during load only, not during a search |
| AC-32 | Third demo site without editing `cms/src` | — (procedure in Architecture.md 15.5) | Gap: the documented third-site check is executed in Phase 8 (step 8.3) |
| AC-33 | Each module receives only its config section | `tests/unit/architecture.test.mjs` — T-ARCH R6 (static, `core/*`); `tests/unit/config.test.mjs` (sections isolated/freshly copied) | Covered with limitation: the AST R6 check covers `core/*`; for `ui/*`/`app.js` section-passing is by construction in `app.js` wiring (integration tests drive it with per-section fakes) but is not AST-checked |
| AC-34 | CMS gzip payload reported vs budget | `tools/perf-run.mjs` T-PERF-PAYLOAD, `docs/perf-results.md` | Covered by report (Phase 7): 68,987 B gzip vs 60,000 B target (miss) and 80,000 B hard limit (under) |
| AC-35 | History safety (12.3.1) | `tests/unit/state.test.mjs` — T-URL-HIST-1/3/4; `tests/integration/url-history.test.mjs` — T-URL-HIST-5; `tests/browser/url-history.test.mjs` — T-URL-BROWSER, T-URL-HOSTPUSH-1..3 | Covered |
| AC-36 | Publication snapshot consistency (6.3.1) | `tests/integration/gen-data.test.mjs` — T-GEN-* (staged validate-then-publish, manifest last); `tests/integration/validate.test.mjs`; `tests/integration/loader.test.mjs` — T-RESYNC; `tests/browser/refresh.test.mjs` (7.6 recovery in Chromium); `tests/browser/failure-modes.test.mjs` — F-15 | Covered with limitation: the 15.6 publication-visibility checks (a)–(c) on a real deployment are manual (`docs/deploy-check.md`) |

## Section 13 failure-mode rows (AC-25 detail)

| Row | Where tested | Status |
|---|---|---|
| F-01 feature check | `tests/integration/app.test.mjs` (stubbed globals); `tests/browser/failure-modes.test.mjs` (fetch removed in Chromium) | Covered |
| F-02 below-baseline syntax | — | Gap: a module that cannot parse never runs; cannot be triggered in Chromium (covered by B1 lint + the manual device checklist) |
| F-03 multiple instances | `tests/integration/app.test.mjs`; `tests/browser/failure-modes.test.mjs` | Covered |
| F-04 config fetch | `tests/browser/failure-modes.test.mjs` (config-missing) | Covered |
| F-05 config invalid | `tests/browser/failure-modes.test.mjs` (config-bad-json, config-no-data-path) | Covered |
| F-06 config version | `tests/browser/failure-modes.test.mjs` (config-unsupported-version) | Covered |
| F-07 optional config invalid | `tests/browser/failure-modes.test.mjs` (config-optional-invalid renders with defaults) | Covered |
| F-08/F-09 manifest fetch | `tests/browser/failure-modes.test.mjs` (manifest-missing; route-abort with working retry) | Covered |
| F-10 manifest invalid | `tests/browser/failure-modes.test.mjs` (manifest-bad-json) | Covered |
| F-11 manifest version | `tests/browser/failure-modes.test.mjs` (manifest-unsupported-version) | Covered |
| F-12 taxonomy fetch/invalid | `tests/browser/failure-modes.test.mjs` (taxonomy-missing, taxonomy-bad-json) | Covered |
| F-13 catalog fetch/invalid | `tests/browser/failure-modes.test.mjs` (catalog-missing, catalog-bad-json) | Covered |
| F-14 stock fetch/invalid | `tests/browser/failure-modes.test.mjs` (stock-missing, stock-bad-json) | Covered |
| F-15 data-file 404 race | `tests/browser/failure-modes.test.mjs` (datafile-404-race: manifest x2, catalog x1); recovery success case in `tests/browser/refresh.test.mjs` | Covered |
| F-16 invalid records/duplicates | `tests/browser/failure-modes.test.mjs` (invalid-records, first-wins) | Covered |
| F-17 invalid stock entries | `tests/browser/failure-modes.test.mjs` (invalid-records: bad status, 3-decimal price hidden) | Covered |
| F-18 orphan/no stock | `tests/browser/failure-modes.test.mjs` (invalid-records orphan ignored) | Covered |
| F-19 image load failure | `tests/browser/behaviour.test.mjs` — T-IMAGE-FALLBACK; `tests/browser/failure-modes.test.mjs` (images/missing-file) | Covered |
| F-20 invalid image id/base | `tests/browser/failure-modes.test.mjs` (invalid-records bad id; images/invalid-base resolves nothing) | Covered |
| F-21 empty catalogue | `tests/browser/behaviour.test.mjs`; `tests/browser/failure-modes.test.mjs` | Covered |
| F-22 index build failure | — | Gap: needs fault injection into the chunked index build (abort mid-build is timing-dependent and the instance is being destroyed); the `E_INDEX` catch path in `app.js` is not otherwise reachable without sabotaging product code |
| F-23 refresh failure | `tests/browser/failure-modes.test.mjs`; `tests/browser/refresh.test.mjs`; `tests/integration/app.test.mjs` | Covered |
| F-24 freshness states | `tests/browser/freshness-ui.test.mjs` (missing/invalid/future rows) | Covered |
| F-25 strings failure | `tests/browser/failure-modes.test.mjs` (degraded to the 17.2 subset) | Covered |
| F-26 bad `cms-product` | `tests/browser/url-history.test.mjs` (invalid + ineligible ids); `tests/browser/failure-modes.test.mjs` | Covered |
| F-27 per-card render exception | — | Gap: needs fault injection into card rendering; guarded data cannot produce it through the public API |
| F-28 shell render exception | — | Gap: needs fault injection into shell/list rendering, same reason as F-27 |
| F-29 `showModal` unsupported | `tests/browser/dialog.test.mjs` — T-DIALOG fallback (showModal removed) | Covered |
| F-30 container removed by host | `tests/browser/failure-modes.test.mjs` (remove + popstate/visibility + destroy, no throw) | Covered |
| F-31 invalid CMS params | `tests/browser/failure-modes.test.mjs` (full normalisation, foreign parts kept) | Covered |
| F-32 client clock wrong | Observable effect covered by the 9.7 future row in `tests/browser/freshness-ui.test.mjs` | Covered (effect); the wrong clock itself is undetectable by design (18.4) |
| F-33 incomplete eligible subset | `tests/browser/failure-modes.test.mjs` (invalid-records diagnostics aggregated, counts exact) | Covered |

## Manual items remaining (not gaps in automated coverage)

- AC-26 manual part: oldest-device checklist (`docs/device-checklist.md`, written in Phase 7).
- AC-29 manual part: GitHub Pages + custom-domain deployment checks and the
  15.6 publication-visibility checks (a)–(c) (`docs/deploy-check.md`, written in Phase 7).
- Gate G4/G5 visual reviews (person gates, Architecture.md/Instructions.md).
