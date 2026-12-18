# Phase 4 Verification

**Date:** 2026-12-18
**Auditor:** OpenCode (fresh audit session; no reliance on PROGRESS.md claims except as pointers)
**Phase:** 4 — Loader, application and UI (steps 4.1–4.8)
**Compared baseline:** `phase-3-ready` (`f7526a0d2323724a62fc602cbd59d6afb33b9a94`)

## Commands run (evidence)

| Command | Result |
|---|---:|
| `git status --short` | (empty) — clean working tree |
| `git show-ref --tags` | `phase-2-ready` = `60b48ad...`, `phase-3-ready` = `f7526a0...` present |
| `git diff --name-only phase-3-ready..HEAD -- package.json package-lock.json Architecture.md Instructions.md` | (empty) — no diff in guarded files |
| `git ls-files -- build node_modules` | (empty) — no tracked files under `build/` or `node_modules/` |
| `node --version && npm --version` | `v26.12.1`, `11.20.0` |
| `npm test` | **267 pass / 0 fail** (tests 267, suites 0, pass 267, fail 0, duration_ms 14483.0855); includes `tests/browser/mount.test.mjs` T-MOUNT PASS |
| `npm run lint:source` | `lint:source OK (22 files)` |
| `npm run lint:css` | `lint:css OK (1 file)` |
| `npm run validate -- sites/sunrise-kirana` | `validate: OK (0 errors, 0 warnings)` |
| `npm run validate -- sites/shree-stationery` | `validate: OK (0 errors, 0 warnings)` |

Step commits present (all phase 4 steps): `3bc6845 step(4.1)`, `b4bdd26 step(4.2)`, `5b1c59a step(4.3)`, `e4b549d step(4.4)`, `8b12e72 step(4.5)`, `26d2063 step(4.6)`, `8d28d9f step(4.7)`, `7bb1f31 step(4.8)`.

## Exit conditions (Instructions.md Phase 4)

| Exit condition | Status | Evidence |
|---|---|---|
| Green (tests + lints) | PASS | `npm test` 267 pass / 0 fail; `lint:source` OK (22 files); `lint:css` OK (1 file) (rerun this audit). |
| Known gaps listed in `PROGRESS.md` | PASS | PROGRESS records Phase 4 browser-level gaps deferred to Phase 6 (T-LOAD-UI/T-REFRESH-UI, native dialog path, T-URL-BROWSER/HOSTPUSH, browser freshness/search/filter/sort/image-fallback) and notes Gate G4 pending. |
| Gate G4: the user views the first working catalogue | MANUAL | Person gate; not recorded as passed (and must not be). |

## Acceptance (Instructions.md Phase 4)

| Acceptance item | Status | Evidence |
|---|---|---|
| AC-01 (one page) — mount renders catalogue on a demo site with no console errors (T-MOUNT) | PASS | `tests/browser/mount.test.mjs` "4.8 T-MOUNT: smoke page mounts, renders cards, no console errors, destroy cleans up" PASS (Playwright/Chromium, mounts against sunrise-kirana seed data; asserts cards+summary render, no console/page errors). Full AC-01 names both demo sites; Phase 4 acceptance scopes to "one page"; Phase 5 covers both-site/root deployment. |
| AC-02 — Mounting never rejects or throws (scoped) | PASS (Phase 4 scope) | `tests/integration/app.test.mjs` "4.3: mount resolves a handle, renders products, fires cms:ready, never rejects" PASS; mount also resolves (no reject) on config fetch failure, mandatory config failure, unsupported schema, strings failure, missing feature, multiple instances. Full "any scenario of fixtures/scenarios" / browser T-LOAD-UI remains Phase 6. |
| AC-13 — Failed refresh leaves previous snapshot/search results/rendered list identical | PASS | `tests/integration/app.test.mjs` "AC-13/T-REFRESH: a failed refresh keeps the old snapshot and list identical" PASS. |
| AC-14 — Manifest-only update changes only timestamp/banner; no update bar, no data fetch, no list re-render | PASS | `tests/integration/app.test.mjs` "AC-14/T-REFRESH: a manifest-only update shares data, updates freshness, no update bar, no data refetch" PASS. |
| AC-15 — datasetVersion change shows update bar; Refresh swaps atomically and keeps valid UI state | PASS | `tests/integration/app.test.mjs` "T-REFRESH: a datasetVersion change builds the new index before swapping and resolves true" PASS; "AC-15/T-REFRESH: a visibility check with a new datasetVersion shows the update bar only" PASS. (Full browser T-FRESH-UI interaction remains Phase 6.) |
| AC-16 — Mandatory config failures fatal and request no dataset; optional failures take documented defaults; no default can change a data or image location | PASS | Unit: `tests/unit/config.test.mjs` T-CONFIG-* PASS (defaults, mandatory fatal with no sections, no default dataset location, optional fallbacks, isolation). App wiring: `tests/integration/app.test.mjs` F-04 config fetch failure fatal/requests no dataset and F-05 mandatory config failure E_CONFIG_INVALID/requests no dataset PASS. |
| AC-18 — If any of catalogue/stock/taxonomy fails on initial load, no catalogue shown; failure panel appears | PASS (loader/app scope) | `tests/integration/app.test.mjs` F-04/F-05/F-11 mount-failure cases resolve with panel/error (no throw); `tests/unit/loader.test.mjs` + `tests/integration/loader.test.mjs` cover T-LOAD/T-RESYNC failure paths. Browser-level T-LOAD-UI panel assertions remain Phase 6. |
| AC-25 (loader-level cases) — Triggerable section-13 rows have tests; no failure throws out of API | PASS (loader-level scope) | Loader/app tests cover F-01/F-03/F-04/F-05/F-11/F-25 plus T-LOAD/T-RESYNC cases; mounts never reject. Full "every row of section 13" browser coverage is Phase 6 by plan. |
| AC-12 — No shipped string (i18n/en.json, rendered DOM) or fixture implies shop closure | PASS (string-scan/file scope) | `tests/unit/i18n-en.test.mjs` "4.1/AC-12: no shipped string contains a forbidden closure term" PASS (scans en.json values); banner exactness also asserted. Rendered-DOM scan is Phase 6 T-FRESH-UI per PROGRESS. |

## AC evidence (Phase 4 claimed scope)

| AC | Named test(s) observed | Pass |
|---|---|---|
| AC-01 | `tests/browser/mount.test.mjs` — T-MOUNT | yes |
| AC-02 | `tests/integration/app.test.mjs` never-reject/F-* mount cases; `tests/unit/loader.test.mjs` T-LOAD/T-RESYNC | yes |
| AC-12 | `tests/unit/i18n-en.test.mjs` "4.1/AC-12..." | yes |
| AC-13 | `tests/integration/app.test.mjs` "AC-13/T-REFRESH..." | yes |
| AC-14 | `tests/integration/app.test.mjs` "AC-14/T-REFRESH..." | yes |
| AC-15 | `tests/integration/app.test.mjs` "T-REFRESH..."/"AC-15/T-REFRESH..." | yes |
| AC-16 | `tests/unit/config.test.mjs` T-CONFIG-*; `tests/integration/app.test.mjs` F-04/F-05 | yes |
| AC-18 | `tests/unit/loader.test.mjs`, `tests/integration/loader.test.mjs` T-LOAD/T-RESYNC; `tests/integration/app.test.mjs` F-04/F-05/F-11 | yes |
| AC-25 | `tests/unit/loader.test.mjs`, `tests/integration/loader.test.mjs`, `tests/integration/app.test.mjs` (loader-level F-* cases) | yes (scoped) |

## Independent checks

| Check | Status | Evidence |
|---|---|---|
| Every phase 4 step has a `step(<id>)` commit | PASS | `git log --grep="step(4."` shows 4.1–4.8. |
| `git status` clean | PASS | empty. |
| Guarded files unchanged since `phase-3-ready` | PASS | diff on package.json/package-lock.json/Architecture.md/Instructions.md empty. |
| No tracked files under `build/` or `node_modules/` | PASS | `git ls-files -- build node_modules` empty. |
| Each claimed AC has a passing named test/family | PASS (see AC table) | AC-13/14/15/12 carry literal AC IDs in test names; AC-01 maps to named T-MOUNT; AC-02/16/18/25 map to named T-LOAD/T-CONFIG/T-REFRESH families cited by Architecture and passing in this run. |
| Both demo sites validate | PASS | both `npm run validate -- sites/<name>` commands returned OK (0 errors, 0 warnings). |

## Deviations from Architecture.md

- None observed by this audit in the guarded Architecture.md/Instructions.md files (no diff since `phase-3-ready`). Implementation-level assumptions/deviations are recorded in PROGRESS (A-07..A-12, scope notes); none contradict cited Phase 4 contracts.

## Assumptions

- A-07–A-12 as recorded in PROGRESS (loader `loadDataFiles` helper; CMS version constant parity-tested against `cms/VERSION`; pre-instance literal error panels; display-order application in controls; undeclared-attr keying; smoke-test root/img mapping). These are within Architecture freedom / test-harness wiring; no contract shape change.
- Audit treated "test that names it exists" as satisfied by the Architecture-named test IDs (T-MOUNT/T-LOAD/T-RESYNC/T-CONFIG/T-REFRESH/AC-literal names) present in passing tests.

## Open questions

- Q1 (carried, non-blocking): connected model / context window (from PROGRESS).
- Q3 (carried, non-blocking): `dataFile` pattern meaning (from PROGRESS).
- No new Phase 4 blocking question found by this audit.

## Manual items for a person (do not block READY)

- **Gate G4 (required before Phase 5):** a person views the first working catalogue (sunrise-kirana / shree-stationery mount) and confirms it is acceptable. This is the Phase 4 human gate per Instructions.md and AGENTS.md Automation override.
- Real-device/mobile, real GitHub Pages deployment/publication-visibility checks, and real-browser visual confirmation remain manual (later phases / deploy checklists).
- `npm run test:browser` script is still the Phase 5/6 stub message; the actual browser smoke test currently runs under `npm test` (observed). Not a blocker, but worth aligning when Phase 5/6 wires browser scripts.

PHASE 4: READY
