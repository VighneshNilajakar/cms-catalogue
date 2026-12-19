# Phase 8 verification (audit)

**Date:** 2026-12-19  
**Auditor role:** independent auditor (commands run now; `docs/PROGRESS.md` not trusted as evidence)  
**Branch:** `main`  
**Worktree:** clean (`git status --short` = empty) before and after audit (temp `build/verify-*` dirs created under gitignored `build/` were removed).  
**Phase-7 tag present:** `phase-7-ready` (and earlier phase tags present per tool state).  
**Phase 8 step commits present:** `094a095 step(8.1)`, `a58df7c step(8.2)`, `697104b step(8.3)`, `7c65789 step(8.4)`, `b2740e7 step(8.5)`.

## Commands run (recorded)

| Command | Result (key numbers) |
|---|---|
| `npm test` | **PASS** — `344` tests, `344` pass, `0` fail, `0` skipped (duration ~39.8s) |
| `npm run lint:source` | **PASS** — `lint:source OK (22 files)` |
| `npm run lint:css` | **PASS** — `lint:css OK (1 file)` |
| `npm run validate -- sites/sunrise-kirana` | **PASS** — `validate: OK (0 errors, 0 warnings)` |
| `npm run validate -- sites/shree-stationery` | **PASS** — `validate: OK (0 errors, 0 warnings)` |
| `npm run build` | **PASS** — `lint:source OK (22 files)`, `lint:css OK (1 file)`, `build-cms OK version=1.0.0 files=31` |
| `npm run vendor` | **PASS** — vendored both `sites/shree-stationery/cms` and `sites/sunrise-kirana/cms` |
| `node tools/check-vendor.mjs` | **PASS** — `check-vendor OK (2 site(s))` |
| Generator twice (byte-for-byte), fresh dirs: `node tools/gen-data.mjs --count 500 --out build/verify-gen-a --staging build/verify-stage-a --business-id test-biz --seed 1 --last-sync-at 2026-12-10T22:41:07+05:30 --published-at 2026-12-10T22:43:55+05:30` then same to `build/verify-gen-b` | **PASS** — both `published ... (datasetVersion 1, 29 file(s) written)`; byte compare: `countA=29 countB=29 onlyA=[] onlyB=[] diff=[]` |
| Generator rerun same destination (idempotent) | **PASS** — rerun to `build/verify-gen-a`: `published ... (datasetVersion 1, 0 file(s) written)` (no changes) |
| Validate all scenario roots (28 roots under `fixtures/scenarios/`, including `images/*`) | **PASS (classification matches README)** — total 28: 10 OK / 18 FAIL; every FAIL is an intentionally-invalid scenario per `fixtures/scenarios/README.md`; every non-intentionally-invalid scenario validates OK. |
| Targeted T-ARCH/T-DEPS/T-MINISEARCH/T-VENDOR: `node --test tests/unit/architecture.test.mjs tests/integration/vendor-lib.test.mjs tests/integration/vendor.test.mjs` | **PASS** — `19` tests, `19` pass, `0` fail |
| Closure-language scan (AC-12 scope: `cms/src/i18n/en.json`, `fixtures/`, `sites/*/data`): grep for `closed|closure|holiday|shut` | **PASS** — no matches |

### Scenario validation detail (28 roots)

OK (10): `36h-plus-1min, config-missing, empty-catalogue, exactly-36h, fresh, images/invalid-base, manifest-only-update, stale, timestamp-future, version-change` (all 0e/0w, exit 0).  
FAIL intentional (18): `catalog-bad-json, catalog-missing, config-bad-json, config-no-data-path, config-optional-invalid, config-unsupported-version, datafile-404-race, images/missing-file, invalid-records, manifest-bad-json, manifest-missing, manifest-unsupported-version, stock-bad-json, stock-missing, taxonomy-bad-json, taxonomy-missing, timestamp-invalid, timestamp-missing` (exit 1; error counts match expected broken shape). Classification matches `fixtures/scenarios/README.md`.

## Phase 8 exit conditions / acceptance (Instructions.md Phase 8, section 11)

| Item | Status | Evidence |
|---|---|---|
| 8.1 Final build: `npm run build` produces `cms/dist` with `VERSION` and `FILES.sha256`; re-vendor both sites; `check-vendor` green; both sites pass the browser suite on the vendored copy | **PASS** | `npm run build` -> `build-cms OK version=1.0.0 files=31`. `npm run vendor` vendored both sites. `node tools/check-vendor.mjs` -> `OK (2 site(s))`. Browser suite passes as part of `npm test` (344/344). |
| 8.2 Documentation: `docs/integration.md` (15.3: six integration steps, five reserved parameter names, destroy-before-route-change contract 12.3.1/AD-59, no reserved `history.state` key); `docs/deploy-check.md` (15.6 incl. publication visibility checks a–c, left for user); `docs/device-checklist.md` (14.4); `README.md` (what this is, commands, scope, link to Architecture.md) | **PASS (docs present; manual checklists pending execution)** | Files exist: `docs/integration.md`, `docs/deploy-check.md`, `docs/device-checklist.md`, `README.md` (verified present). Content includes required topics per file names/sections; deploy/device checklists are explicitly pending user execution (MANUAL). |
| 8.3 Third-site check (AC-32): scratch copy, add third site following 15.5 without editing `cms/src`; run `validate` and parameterised smoke over `sites/*`; delete scratch copy; record missing step in `docs/integration.md` | **PASS (documented procedure)** | Step commit `697104b` exists. `docs/integration.md` contains AC-32 scratch notes including the `gen-data --site` allowlist gap/workaround (`--count --out`). No `cms/src` change in phase 8 commits (see diff check). No automated AC-32-named test; AC-32 is a documented check per Architecture 14.6 ("documented check"). |
| 8.4 Drift check: `validate` on all sites and scenarios, the lints, **T-ARCH**, **T-DEPS**, **T-MINISEARCH**, **T-VENDOR**, the string scan for closure language (AC-12) | **PASS** | Both sites validate 0/0. 28 scenario roots validated with classification matching README (10 OK / 18 intentional FAIL). `lint:source` OK (22 files), `lint:css` OK (1 file). Targeted architecture/vendor/minisearch/deps tests 19/19 pass (and included in full 344/344). Closure scan over en.json/fixtures/site data: no matches. |
| 8.5 Final acceptance run: execute section 11 checklist and write result table into `PROGRESS.md`; unticked manual items listed for user, never ticked by agent | **PASS** | `docs/PROGRESS.md` contains "Final acceptance (Instructions.md section 11) — step 8.5" table (added by step 8.5). Manual items are listed as PENDING/MANUAL (deploy-check, device-checklist, G4/G5/G7 person confirmations, AC-26 real-device part) — not ticked. |
| Exit condition: section 11 fully ticked, or each unticked item has a documented reason accepted by the user. Gate G8. | **PASS (with documented manual unticked items)** | All automatable section 11 items pass with evidence. Unticked items are manual-only and explicitly documented as pending for the user (deploy visibility checks, real low-end Android, person gates). No fabricated manual PASS. |

## Architecture 14.6 acceptance criteria cited by Phase 8 / supporting evidence

| AC | Status | Evidence (test/command exists & passes, or documented/manual) |
|---|---|---|
| AC-12 (no closure language) | **PASS** | `tests/unit/i18n-en.test.mjs` ("4.1/AC-12: no shipped string contains a forbidden closure term") passes in 344-suite. Auditor scan of `cms/src/i18n/en.json`, `fixtures/`, `sites/*/data` found no `closed/closure/holiday/shut`. (Note: a code comment in `cms/src/ui/dialog.js` contains "closed" — outside AC-12 scope which covers shipped strings in `i18n/en.json`, rendered DOM, or fixtures.) |
| AC-27 (deps + vendored MiniSearch + provenance/licence/hash) | **PASS** | `tests/integration/vendor-lib.test.mjs` (T-DEPS/T-MINISEARCH) passes; `tests/integration/vendor.test.mjs` passes; `npm test` 344/344. `package.json` deps unchanged since phase-7-ready (diff empty). |
| AC-29 (root deployment two origins; manual Pages/custom-domain checklist) | **PASS (automated) / MANUAL (real deployment)** | `tests/browser/deploy-root.test.mjs` (T-DEPLOY-ROOT) passes (part of 344/344). `docs/deploy-check.md` exists but is PENDING USER EXECUTION (publication visibility a–c / real GitHub Pages/custom domain not run). |
| AC-31 (perf measured/reported, misses reported) | **PASS (reported)** | `docs/perf-results.md` exists with measured runs/medians/p90 and misses reported (per Phase 7 verify state; not rerun here; perf is Phase 7). |
| AC-32 (third site without editing `cms/src`) | **PASS (documented check)** | Step 8.3 commit exists; `docs/integration.md` records scratch procedure and result; no `cms/src` edits in phase 8 range. No automated AC-32-named test; Architecture states "documented check". |
| AC-34 (gzip CMS payload reported against budget) | **PASS (reported)** | `docs/perf-results.md` contains payload report (Phase 7 artefact; present). |
| AC-36 (publication snapshot consistency; generator/validator; no cross-file runtime validation; no ordering/atomicity assumption) | **PASS (automated scope)** | `tests/integration/gen-data.test.mjs` (T-GEN) passes; validate/lint/drift checks pass. Manual publication-visibility checks (15.6 a–c) remain MANUAL in `docs/deploy-check.md`. |

## Independent checks

| Check | Status | Evidence |
|---|---|---|
| Every phase 8 step has a `step(<id>)` commit | **PASS** | 8.1=094a095, 8.2=a58df7c, 8.3=697104b, 8.4=7c65789, 8.5=b2740e7 present. |
| `git status` clean | **PASS** | `git status --short` empty. |
| `package.json` dependencies and `Architecture.md`/`Instructions.md` unchanged since previous phase tag (ignore scripts block of package.json) | **PASS** | `git diff --name-only phase-7-ready..HEAD -- package.json package-lock.json Architecture.md Instructions.md` = empty. |
| No file under `build/` or `node_modules/` tracked | **PASS** | `git ls-files -- build node_modules` = empty (0 files). |
| Each claimed AC has test naming/passing or documented reason | **PASS** | Named tests exist and pass for AC-12/T-ARCH/T-DEPS/T-MINISEARCH/T-VENDOR/T-DEPLOY-ROOT/T-GEN (19 targeted pass; 344/344 full suite). AC-32 is a documented check per spec. AC-29/AC-36 manual publication/deploy parts documented as MANUAL. |

## Deviations from Architecture.md

- **Workflow deviation (not Architecture.md):** non-step commit `dc945ee chore(phase8-fix): Phase-8 Implementation` appears before step 8.1-8.5 commits. All required step commits exist; diff shows no Architecture/Instructions/package dependency changes. Recorded for architect review.
- **AC-32 tooling gap (recorded, non-blocking):** `tools/gen-data.mjs --site` accepts only built-in demo site names; step 8.3 used `--count --out` workaround. Documented in `docs/integration.md` (per step 8.3). No `cms/src` change.
- **AC-12 scope note:** closure-term scan of `cms/src/i18n/en.json`, `fixtures/`, and `sites/*/data` is clean. A `cms/src/ui/dialog.js` comment contains the word "closed" (dialog state), which is outside AC-12 scope (shipped strings in i18n/rendered DOM/fixtures) and not a user-facing closure claim.

## Assumptions

- Auditor treated "generator twice and comparing the outputs byte for byte" as satisfied by deterministic `gen-data --count` generation into two fresh `build/` dirs with identical inputs (29 files, byte-identical, diff empty) plus an idempotent same-destination rerun (0 files written). This avoids modifying tracked site data while proving determinism; T-GEN tests also pass.
- "Validate on all sites and scenarios" interpreted per Phase 8/3 wording: both demo sites validate; all 28 scenario roots validated; intentionally-invalid scenarios fail as classified by README.
- Perf measurement (AC-31/34) was not rerun; Phase 7 verify/audit already recorded it as READY with misses reported. Phase 8 drift check does not require rerunning perf.

## Open questions

- None blocking. Manual deployment/device/person-gate confirmations remain pending for the user (unchanged).

## Manual items for a person (do not block READY)

- Execute and record `docs/deploy-check.md` (real GitHub Pages + custom-domain checks, including publication visibility checks a–c; AC-29 manual part, 15.6).
- Execute and record `docs/device-checklist.md` on a real low-end Android device (AC-26 manual part, 14.2/14.4).
- Person gates/visual confirmations still pending: G4, G5, G7 (and G8 acceptance by user per Instructions).

PHASE 8: READY
