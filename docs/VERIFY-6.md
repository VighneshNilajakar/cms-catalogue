# Phase 6 Verification (independent audit)

**Auditor:** OpenCode (fresh session, auditor role; not the phase author)
**Date:** 2026-12-19
**Scope:** Phase 6 exit conditions and acceptance (Instructions.md "Phase 6 — Browser suites, failure modes and accessibility", steps 6.1–6.9) and the AC rows Phase 6 cites: AC-02, AC-05, AC-07, AC-08, AC-10, AC-11, AC-13, AC-14, AC-15, AC-18, AC-19, AC-21, AC-24, AC-25, AC-26, AC-30, AC-35, AC-36, plus the phase acceptance over AC-01..AC-36 (Architecture.md 14.6).
**Rule:** Trust commands run now, not `docs/PROGRESS.md`. (Per supermemory/project instruction.)

## Commands run now (evidence)

| Command | Result (key numbers) |
|---|---|
| `npm test` | **PASS** — `tests 344 / pass 344 / fail 0 / cancelled 0 / skipped 0 / todo 0` (duration 43813.4 ms) |
| `npm run lint:source` | **PASS** — `lint:source OK (22 files)` |
| `npm run lint:css` | **PASS** — `lint:css OK (1 file)` |
| `npm run validate -- sites/sunrise-kirana` | **PASS** — `validate: OK (0 errors, 0 warnings)` |
| `npm run validate -- sites/shree-stationery` | **PASS** — `validate: OK (0 errors, 0 warnings)` |
| `node tools/check-vendor.mjs` | **PASS** — `check-vendor OK (2 site(s))` |
| `node --test tests/browser/behaviour.test.mjs tests/browser/dialog.test.mjs tests/browser/url-history.test.mjs tests/browser/freshness-ui.test.mjs tests/browser/failure-modes.test.mjs tests/browser/refresh.test.mjs tests/browser/accessibility.test.mjs tests/browser/limits.test.mjs` | **PASS** — `tests 57 / pass 57 / fail 0` (all Phase 6 browser suites 6.1–6.8 rerun standalone, incl. `T-LIMIT-10000` mount diagnostic 1086 ms, not asserted against any Phase 7 target) |
| `node tools/commit-step.mjs status` | branch `main`, 0 uncommitted files, tags `phase-2-ready, phase-3-ready, phase-4-ready, phase-5-ready`, steps 6.1–6.9 all done |

## Independent checks

| Check | Result | Evidence |
|---|---|---|
| Every phase 6 step has a `step(<id>)` commit | **PASS** | `git log --oneline` shows `350941f step(6.9)`, `0f3274b step(6.8)`, `ca37d3d step(6.7)`, `4ccc1d5 step(6.6)`, `1378951 step(6.5)`, `9b41a05 step(6.4)`, `df68809 step(6.3)`, `719e425 step(6.2)`, `a910233 step(6.1)` (matches tool state). |
| `git status` clean | **PASS** | `git status --short --branch` => `## main...origin/main` (no modified/untracked files), before and after the test runs above. |
| `package.json` / `package-lock.json` / `Architecture.md` / `Instructions.md` unchanged since previous phase tag, ignoring `package.json` scripts block | **PASS** | `git diff --stat phase-5-ready..HEAD -- package.json package-lock.json Architecture.md Instructions.md` => empty (no diff at all, scripts included). |
| No file under `build/` or `node_modules/` tracked | **PASS** | `git ls-files build node_modules` => empty output. |
| For each AC Phase 6 claims, a named test exists and passes | **PASS (scoped per traceability)** | Named tests found by grep in `tests/` (T-SEARCH-UI, T-FILTER, T-SORT, T-IMAGE-FALLBACK, T-DIALOG, T-URL-BROWSER, T-URL-HOSTPUSH-1..3, T-FRESH-UI, T-LOAD-UI/F-rows, T-A11Y, T-LIMIT-10000, T-IMGDIR) and passed in the 344-pass `npm test` and the 57-pass targeted browser rerun. ACs with recorded gaps/limitations are listed in the AC table below, not silently claimed. |
| Traceability file complete | **PASS** | `docs/ac-traceability.md` has one row per AC-01..AC-36 (36 rows) plus an F-01..F-33 appendix (33 rows); every row carries Covered / Covered with limitation / Gap with reason. |

## Phase 6 exit conditions (Instructions.md)

| Exit condition | Status | Evidence |
|---|---|---|
| Full `npm test` green | **PASS** | `npm test` 344 pass / 0 fail, run now; `lint:source` OK (22 files); `lint:css` OK (1 file); both demo sites validate 0/0; check-vendor OK (2 site(s)). |
| Traceability complete | **PASS** | `docs/ac-traceability.md` maps AC-01..AC-36 with statuses and an F-01..F-33 appendix; gaps carry reasons (manual, later phase, or not triggerable in Chromium). |

## Phase 6 acceptance by step (Instructions.md steps 6.1–6.9)

| Step / acceptance item | Status | Evidence |
|---|---|---|
| 6.1 Behaviour: T-SEARCH-UI (typing, no network per keystroke, results follow unit-tested order), T-FILTER/T-SORT, Show more, empty/zero-result with `Search all categories` hint, T-IMAGE-FALLBACK (AC-05, AC-07, AC-08, AC-21) | **PASS** | `tests/browser/behaviour.test.mjs` names/passes `6.1 T-SEARCH-UI...`, `6.1 T-FILTER: category ANDs with text...`, `6.1 T-FILTER availability chips...`, `6.1 T-SORT...`, `6.1 T-IMAGE-FALLBACK` x2 — all in the 57-pass targeted rerun and the 344-pass suite. |
| 6.2 Dialog: T-DIALOG open, close by button/Esc/backdrop, focus placement and return, scroll lock, fallback with `showModal` removed | **PASS** | `tests/browser/dialog.test.mjs` `6.2 T-DIALOG native` x2 and `6.2 T-DIALOG fallback (showModal removed)` — pass. Unit-level fallback coverage also in `tests/integration/dialog.test.mjs`. |
| 6.3 URL/history: T-URL-BROWSER, T-URL-HOSTPUSH-1..3 (host `#contact`, `?utm=a%20b`, host state incl. `cmsDialog`/`__cmsCatalogueV1`; open/close-by-each-control/Back/Forward/reopen/direct link/reload/invalid+ineligible/`destroy()`; host pushes with and without `cms-product`; `destroy()` before/after host push; close never changes length/position; no History wrapper/polling) (AC-10, AC-24, AC-35) | **PASS** | `tests/browser/url-history.test.mjs` `6.3 T-URL-BROWSER` x5 and `6.3 T-URL-HOSTPUSH-1/2/3` — pass in targeted rerun. Function-level HIST-1/3/4 in `tests/unit/state.test.mjs` pass in `npm test`. |
| 6.4 Freshness: T-FRESH-UI with Playwright clock for every 9.7 row and scenarios `fresh`, `stale`, `exactly-36h`, `36h-plus-1min`, `timestamp-*`, `manifest-only-update` (AC-11, AC-14) | **PASS** | `tests/browser/freshness-ui.test.mjs` `6.4 T-FRESH-UI 9.7 row: ...` (per-row), timestamp-missing/invalid, dialog banner, manifest-only-update — pass. Exact banner string also asserted in `tests/unit/i18n-en.test.mjs` / `tests/unit/freshness.test.mjs`. |
| 6.5 Failure modes: one test per triggerable F-01..F-33 row and per 14.8 scenario; panel/notice asserted; no exception escapes `mountCatalogue`; untriggerable rows listed (AC-02, AC-18, AC-25, AC-26). T-LOAD-UI | **PASS (triggerable rows) / recorded gaps** | `tests/browser/failure-modes.test.mjs` names/passes `6.5 T-LOAD-UI`, F-01, F-03, F-04/F-05, F-06/F-07, F-08..F-11, F-12..F-14 (per scenario), F-15, F-16/F-17/F-18/F-33, F-19/F-20, F-21, F-23, F-25, F-26/F-31, F-30; F-24 via freshness-ui, F-29 via dialog fallback, F-32 observable effect via the 9.7 future row. F-02/F-22/F-27/F-28 are recorded in the traceability appendix as not triggerable in Chromium (below-baseline parse, index-build/render fault injection) — not faked. All scenario mounts assert no throw/`pageerror`. |
| 6.6 Refresh/version change: update bar, atomic swap, state preservation, failed refresh keeps old snapshot, new-manifest-before-file recovers via 7.6 restart or fails safely (AC-13, AC-15, AC-36) | **PASS** | `tests/browser/refresh.test.mjs` (bar on visibility check + atomic swap keeping state; failed refresh keeps snapshot/list/search; 7.6 restart recovery; manifest-only freshness-only) — pass in targeted rerun; `tests/integration/app.test.mjs` T-REFRESH-* also pass in `npm test`. |
| 6.7 Accessibility: T-A11Y keyboard-only run, focus order, dialog trap/return, `aria`, both-theme contrast via `tools/lib/contrast.mjs` (AC-30) | **PASS** | `tests/browser/accessibility.test.mjs` `6.7 T-A11Y keyboard-only run...`, `... aria attributes...`, `... contrast: both shipped themes pass 4.5:1...` — pass; `tests/unit/contrast.test.mjs` anchor values pass in `npm test`. |
| 6.8 Limits: T-LIMIT-10000 (s10000 loads/searches/renders), T-IMGDIR (10,000 distinct images in flat directory) (AC-19) | **PASS** | `tests/browser/limits.test.mjs` `6.8 T-LIMIT-10000` and `6.8 T-IMGDIR` — pass (rerun now). s10001 CR-05 rejection covered by `tests/integration/gen-perf.test.mjs` in `npm test`. |
| 6.9 Traceability: `docs/ac-traceability.md` maps AC-01..AC-36; AC without a passing test listed as gap with reason | **PASS** | File present, 36 AC rows + F appendix with statuses (see AC table below); independently read in full by this audit. |
| **Phase acceptance:** every AC except AC-26 (manual part), AC-29 (manual part), AC-31 (Phase 7) and AC-34 (Phase 7) has a passing test or a recorded gap | **PASS** | See AC table below: every AC-01..AC-36 is Covered, Covered with a stated limitation, or a Gap with a stated reason (manual / later phase / not triggerable here). No AC is silently unclaimed. |

## AC evidence (all AC-01..AC-36, Architecture.md 14.6)

Statuses below are the auditor's, from tests run now plus the traceability mapping independently checked against the test files. "Recorded limitation/gap" follows the phase acceptance wording (a passing test **or** a recorded gap); it is not upgraded to a full pass where the traceability states a limitation.

| AC | Named test(s) found | Passed now / in `npm test` | Verdict |
|---|---|---|---|
| AC-01 renders on both sites, no console errors | `tests/browser/mount.test.mjs` T-MOUNT; `tests/browser/deploy-root.test.mjs` T-DEPLOY-ROOT; `tests/browser/isolation.test.mjs` T-ISO-* | Yes (344-pass suite) | **PASS with recorded limitation** (traceability: console-error cleanliness asserted on sunrise-kirana; shree-stationery renders/interacts, same code path) |
| AC-02 mounting never rejects/throws, any scenario | `tests/browser/failure-modes.test.mjs`, `tests/browser/freshness-ui.test.mjs`, `tests/browser/behaviour.test.mjs`, `tests/browser/refresh.test.mjs`; `tests/integration/app.test.mjs`, `tests/integration/loader.test.mjs` | Yes | **PASS** |
| AC-03 only valid+stocked+supported shown | `tests/unit/dataset.test.mjs`, `tests/unit/guards.test.mjs`; browser F-16/17/18 | Yes | **PASS** |
| AC-04 no quantity in data/DOM/index/console | `tests/unit/dataset.test.mjs`, `tests/unit/guards.test.mjs`, `tests/unit/search.test.mjs`, `tests/unit/invalid-fixtures.test.mjs`; `tests/integration/ui.test.mjs` | Yes | **PASS** |
| AC-05 in-memory MiniSearch, never DOM, no network/keystroke | `tests/browser/behaviour.test.mjs` T-SEARCH-UI; `tests/unit/search.test.mjs`; `tests/unit/architecture.test.mjs` T-ARCH R2 | Yes (57-pass rerun) | **PASS** |
| AC-06 golden search behaviours (8.6) | `tests/unit/search.test.mjs` T-NORM/T-TOKEN/T-SEARCH golden/query cap | Yes | **PASS** |
| AC-07 category AND search; zero-result hint | `tests/unit/query.test.mjs` T-FILTER; `tests/browser/behaviour.test.mjs` T-FILTER | Yes | **PASS** |
| AC-08 availability chips, present statuses only | `tests/unit/query.test.mjs`; `tests/browser/behaviour.test.mjs`; `tests/browser/accessibility.test.mjs` | Yes | **PASS** |
| AC-09 deterministic score/name/id ordering | `tests/unit/search.test.mjs` T-RANK; `tests/unit/query.test.mjs` T-SORT; `tests/browser/behaviour.test.mjs` | Yes | **PASS** |
| AC-10 URL state per section 12 | `tests/unit/state.test.mjs` T-URL-*; `tests/integration/url-history.test.mjs`; `tests/browser/url-history.test.mjs` T-URL-BROWSER | Yes | **PASS** |
| AC-11 exact banner iff stale/missing/invalid; 36 h boundary | `tests/unit/freshness.test.mjs`; `tests/unit/i18n-en.test.mjs`; `tests/browser/freshness-ui.test.mjs` T-FRESH-UI | Yes | **PASS** |
| AC-12 no shipped string implies closure | `tests/unit/i18n-en.test.mjs` scan; exact rendered texts in `tests/browser/freshness-ui.test.mjs` and `tests/browser/behaviour.test.mjs` | Yes | **PASS with recorded limitation** (scan covers `en.json`; no fixture/full-DOM scan — traceability) |
| AC-13 failed refresh leaves previous snapshot identical | `tests/integration/app.test.mjs` T-REFRESH-*; `tests/browser/refresh.test.mjs`; `tests/browser/failure-modes.test.mjs` F-23 | Yes | **PASS** |
| AC-14 manifest-only update: timestamp/banner only | `tests/integration/app.test.mjs`; `tests/browser/refresh.test.mjs`; `tests/browser/freshness-ui.test.mjs` | Yes | **PASS** |
| AC-15 datasetVersion change: bar + atomic swap, state kept | `tests/integration/app.test.mjs`; `tests/browser/refresh.test.mjs`; `tests/browser/freshness-ui.test.mjs` | Yes | **PASS** |
| AC-16 configuration contract | `tests/unit/config.test.mjs` T-CONFIG-*; `tests/browser/failure-modes.test.mjs` F-04..F-07 | Yes | **PASS** |
| AC-17 no shard/progressive-load mechanism | `tests/unit/architecture.test.mjs` T-ARCH R7 | Yes | **PASS with recorded limitation** (R7 does not scan documentation; deferral-note exception unenforced — traceability) |
| AC-18 initial data failure: no catalogue, panel | `tests/integration/loader.test.mjs` T-LOAD-*; `tests/browser/failure-modes.test.mjs` F-12/F-13/F-14 | Yes | **PASS** |
| AC-19 10,000 loads/searches/renders; 10,001 rejected | `tests/browser/limits.test.mjs` T-LIMIT-10000 (+T-IMGDIR); `tests/integration/gen-perf.test.mjs` (s10001 CR-05) | Yes | **PASS** |
| AC-20 image URLs from validated parts only | `tests/unit/images.test.mjs` T-IMG-*; `tests/browser/failure-modes.test.mjs` F-20 | Yes | **PASS** |
| AC-21 failed/missing image: letter tile, no extra request | `tests/browser/behaviour.test.mjs` T-IMAGE-FALLBACK; `tests/browser/failure-modes.test.mjs` F-19/F-20 | Yes | **PASS** |
| AC-22 price formatting without rounding; invalid price ineligible | `tests/unit/format.test.mjs` T-PRICE; `tests/unit/guards.test.mjs`, `tests/unit/dataset.test.mjs`; browser F-17 | Yes | **PASS** |
| AC-23 CSS lint; T-ISO-1..5 both sites | `npm run lint:css` now; `tests/browser/isolation.test.mjs` T-ISO-1..5 | Yes | **PASS** |
| AC-24 `destroy()` leaves nothing; URL per 12.7 | `tests/browser/mount.test.mjs` T-MOUNT; `tests/browser/url-history.test.mjs`; `tests/integration/ui.test.mjs`, `tests/integration/app.test.mjs` | Yes | **PASS** |
| AC-25 every triggerable section-13 row tested; nothing throws | `tests/browser/failure-modes.test.mjs` + dialog/freshness files (see F appendix in traceability) | Yes for triggerable rows | **PASS with recorded gaps** (F-02/F-22/F-27/F-28 not triggerable in Chromium — traceability appendix; step 6.5 allows listing them as such) |
| AC-26 ES2020/no banned API; stubbed feature check; manual device checklist | `tests/integration/lint-source.test.mjs`; `tests/unit/architecture.test.mjs`; `tests/integration/app.test.mjs` F-01; `tests/browser/failure-modes.test.mjs` F-01 | Yes (automated parts) | **PASS (automated) / Gap (manual part recorded)** — oldest-device checklist is manual, Phase 8 deliverable |
| AC-27 dependency pin, vendored file, provenance, same-origin only | `tests/integration/vendor-lib.test.mjs` T-DEPS/T-MINISEARCH; `tests/integration/vendor.test.mjs` T-VENDOR; `tests/browser/deploy-root.test.mjs` | Yes; `git diff` shows no dependency change since `phase-5-ready` | **PASS** |
| AC-28 validator fixtures per rule | `tests/integration/validate.test.mjs` T-VALIDATE-*; `tests/unit/valid-fixtures.test.mjs`, `tests/unit/invalid-fixtures.test.mjs`, `tests/unit/schemas.test.mjs` | Yes | **PASS** |
| AC-29 root deployment two origins + manual Pages checklist | `tests/browser/deploy-root.test.mjs` T-DEPLOY-ROOT (Phase 5, still in suite) | Yes (automated part, in 344-pass suite) | **PASS (automated) / Gap (manual part recorded)** — Pages/custom-domain checklist is manual, Phase 8 |
| AC-30 keyboard-only operation; contrast >= 4.5:1 | `tests/browser/accessibility.test.mjs` T-A11Y; `tests/unit/contrast.test.mjs` | Yes (57-pass rerun) | **PASS** |
| AC-31 performance measured vs 14.2 | — | Not run | **Gap recorded — Phase 7 by design** (explicitly excepted by Phase 6 acceptance) |
| AC-32 third site without editing `cms/src` | — (15.5 procedure) | Not run | **Gap recorded — Phase 8 step 8.3 by design** (documented check; listed in traceability) |
| AC-33 each module only its config section | `tests/unit/architecture.test.mjs` T-ARCH R6 (`core/*`); `tests/unit/config.test.mjs` | Yes | **PASS with recorded limitation** (AST check covers `core/*`; `ui/*`/`app.js` by construction, not AST-checked — traceability) |
| AC-34 gzip payload vs budget | — | Not run | **Gap recorded — Phase 7 by design** (explicitly excepted by Phase 6 acceptance) |
| AC-35 history safety (12.3.1) | `tests/unit/state.test.mjs` T-URL-HIST-1/3/4; `tests/integration/url-history.test.mjs` HIST-5; `tests/browser/url-history.test.mjs` T-URL-BROWSER/HOSTPUSH-1..3 | Yes | **PASS** |
| AC-36 publication snapshot consistency (6.3.1) | `tests/integration/gen-data.test.mjs` T-GEN-*; `tests/integration/validate.test.mjs`; `tests/integration/loader.test.mjs` T-RESYNC; `tests/browser/refresh.test.mjs`; `tests/browser/failure-modes.test.mjs` F-15 | Yes | **PASS with recorded limitation** (15.6 publication-visibility checks (a)–(c) on a real deployment are manual — traceability) |

## Deviations from Architecture.md

- **None observed.** No `Architecture.md`/`Instructions.md`/`package.json` diff since `phase-5-ready`.
- **Observation (non-blocking, recorded limitation):** AC-01, AC-12, AC-17, AC-33 and the manual part of AC-36 carry stated limitations in `docs/ac-traceability.md` (console-error assertion on one site only; `en.json`-only closure scan; R7 not scanning documentation; R6 AST scope `core/*`; 15.6 visibility checks manual). These are recorded gaps/limitations under the Phase 6 acceptance wording ("passing test **or** a recorded gap"), not hidden claims; none is treated as FAIL.
- **Observation (bug fixes landed inside Phase 6 steps, not spec deviations):** step 6.3 fixed a stale native dialog close event, step 6.6 fixed the category select value, and step 6.8 fixed a debounce-window search-value overwrite in `cms/src/ui/*`, each found by the new browser tests (commit subjects record them). No contract shape changed; `cms/dist` and both vendored copies match source (`check-vendor OK` now).

## Assumptions

- The audit relied on the current machine's Playwright Chromium install (used successfully: 57/57 Phase 6 browser tests rerun standalone). Environment fact observed now, not fabricated.
- `npm test` includes the browser suites in this repo configuration, consistent with the 344-pass total and the 57-pass targeted rerun.
- T-LIMIT-10000 mount timing (1086 ms diagnostic) is reported as measured diagnostics only; performance targets are Phase 7's (AC-31/AC-34), and no target verdict is implied here.

## Open questions

- None blocking. (AC-26 manual device run, AC-29 manual deployment checklist, and Gates G4/G5 remain person actions; AC-31/AC-32/AC-34 are Phase 7/8 scope.)

## Manual items for a person

- **AC-26 (manual part):** execute and record the oldest-available-device checklist (`docs/device-checklist.md`, Phase 8 deliverable) on a real low-end device — includes the below-baseline-browser behaviour behind F-02.
- **AC-29 (manual part) / AC-36 manual part:** execute and record the real GitHub Pages and custom-domain deployment checks including the 15.6 publication-visibility checks (a)–(c) (`docs/deploy-check.md`, Phase 8 deliverable) on a real deployment. Not executed here.
- **Gates G4/G5 (person gates):** visual review of the catalogue and both demo sites. Not recorded as passed by this audit.
- **F-22/F-27/F-28:** need fault injection into index-build/card-render/shell-render internals; no browser test can trigger them without sabotaging product code (traceability appendix) — consider manual/device-checklist coverage only if the architect wants it.
- **Real device / real deployment:** not run (manual by instruction).

PHASE 6: READY
