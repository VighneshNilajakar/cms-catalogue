# Phase 5 Verification (independent audit)

**Auditor:** OpenCode (fresh session, auditor role; not the phase author)  
**Date:** 2026-12-18  
**Scope:** Phase 5 exit conditions and acceptance (Instructions.md "Phase 5 — Demo sites, vendoring and CSS isolation") and the AC rows Phase 5 cites: AC-01, AC-23, AC-24, AC-27, AC-29 (Architecture.md).  
**Rule:** Trust commands run now, not `docs/PROGRESS.md`. (Per supermemory/project instruction.)

## Commands run now (evidence)

| Command | Result (key numbers) |
|---|---|
| `npm test` | **PASS** — `tests 283 / pass 283 / fail 0 / cancelled 0 / skipped 0 / todo 0` (duration 18003.6 ms) |
| `npm run lint:source` | **PASS** — `lint:source OK (22 files)` |
| `npm run lint:css` | **PASS** — `lint:css OK (1 file)` |
| `npm run validate -- sites/sunrise-kirana` | **PASS** — `validate: OK (0 errors, 0 warnings)` |
| `npm run validate -- sites/shree-stationery` | **PASS** — `validate: OK (0 errors, 0 warnings)` |
| `node tools/check-vendor.mjs` | **PASS** — `check-vendor OK (2 site(s))` |
| `npm run build` | **PASS** — `lint:source OK (22 files)`, `lint:css OK (1 file)`, `build-cms OK version=1.0.0 files=31`; `git status` remained clean after |
| `npm run vendor` | **PASS** — vendored into both sites; `git status` remained clean after |
| `node --test tests/integration/vendor.test.mjs tests/browser/isolation.test.mjs tests/browser/deploy-root.test.mjs` | **PASS** — `tests 13 / pass 13 / fail 0` (T-VENDOR x2, T-ISO-1..5 on both sites, T-ISO-4, T-DEPLOY-ROOT on both sites) |

## Independent checks

| Check | Result | Evidence |
|---|---|---|
| Every phase 5 step has a `step(<id>)` commit | **PASS** | `git log` shows `0224be6 step(5.6)`, `4468f90 step(5.4)`, `c354d2e step(5.3)`, `b1e4d4d step(5.2)`, `aef7708 step(5.1)` (matches tool state). |
| `git status` clean | **PASS** | `git status --short --branch` => `## main...origin/main` (no modified/untracked files). |
| `package.json` / `package-lock.json` / `Architecture.md` / `Instructions.md` unchanged since previous phase tag, ignoring `package.json` scripts block | **PASS** | `git diff --name-only phase-4-ready..HEAD -- package.json package-lock.json Architecture.md Instructions.md` => `package.json` only. Diff shows only the `scripts` block changes (`test:browser`, `build`, `vendor` moved from stubs to real commands); no dependency changes. `Architecture.md`/`Instructions.md` not in diff. |
| No file under `build/` or `node_modules/` tracked | **PASS** | `git ls-files -- build node_modules` empty (count 0 / 0). |
| For each AC Phase 5 claims, a named test exists and passes | **PASS** | See AC table below; named tests found in `tests/` and passed in the runs above. |

## Phase 5 exit conditions (Instructions.md)

| Exit condition | Status | Evidence |
|---|---|---|
| Green | **PASS** | `npm test` 283 pass / 0 fail; `lint:source` OK (22 files); `lint:css` OK (1 file); both site validates 0/0; check-vendor OK (2 site(s)); build/vendor commands succeeded and left git clean. |
| Screenshots of both sites at 360 px and 1280 px in `build/` (not committed) for the user's visual review (Playwright `deviceScaleFactor` 2) | **MANUAL (review) / artifact present** | Files exist in `build/` (not tracked): `sunrise-kirana-360.png` (152640 B), `sunrise-kirana-1280.png` (201841 B), `shree-stationery-360.png` (98923 B), `shree-stationery-1280.png` (168053 B), dated 2026-12-18. The visual review itself is a person gate (G5) — not recorded as passed. |
| Gate G5 | **MANUAL** | Person reviews screenshots / product visuals. Not recorded as passed. |

## Phase 5 acceptance (Instructions.md)

| Acceptance item | Status | Evidence |
|---|---|---|
| AC-01 (both sites) | **PASS (automated evidence)** | `tests/browser/mount.test.mjs` "4.8 T-MOUNT: smoke page mounts, renders cards, no console errors, destroy cleans up" — present and passed in `npm test` (283/283). `tests/browser/deploy-root.test.mjs` `T-DEPLOY-ROOT` mounts both `sunrise-kirana` and `shree-stationery` at `/` and asserts cards+summary render (`hasApp` true, `cards > 0`) on both origins (passed, 2/2). T-ISO-1..3/5 also mount both sites and pass. No console-error assertion in T-DEPLOY-ROOT itself, but T-MOUNT asserts no console/page errors and passed. |
| AC-23 | **PASS** | `npm run lint:css` => `lint:css OK (1 file)`. `tests/browser/isolation.test.mjs` names/passes `T-ISO-1` (both sites), `T-ISO-2` (both sites), `T-ISO-3` (both sites), `T-ISO-4: CSS lint passes (npm run lint:css)`, `T-ISO-5` (both sites) — 9 isolation assertions passed in targeted run; included in `npm test` 283 pass. |
| AC-24 (mount/destroy part) | **PASS (scoped)** | `tests/browser/isolation.test.mjs` `T-ISO-3 (sunrise-kirana|shree-stationery): destroy cleans up fully` asserts no `#cms-root`/`[data-cms-root]`, no injected CMS style/link, `cms-modal-open` removed, `cms-product` removed from URL, handle nulled, container restored (passes on both sites). `tests/browser/mount.test.mjs` T-MOUNT also asserts destroy restores fallback and removes CMS nodes (passes). URL-history browser part (`T-URL-BROWSER`) is Phase 6 scope (not claimed here). |
| AC-29 (automated part) | **PASS (automated part)** | `tests/browser/deploy-root.test.mjs` `T-DEPLOY-ROOT (sunrise-kirana|shree-stationery): served at / on localhost and 127.0.0.1 with same-origin root-relative requests` — passes for both sites; asserts every request same-origin, root-relative, no `/sites/` prefix, no site-name leak, and required `/cms/cms.js`, `/cms/styles/cms.css`, `/config/site.config.json`, `/data/manifest*`, `/data/catalog.*` requests present. Manual GitHub Pages/custom-domain checklist is MANUAL (see Manual items). |
| AC-27 (distribution part) | **PASS (scoped)** | `tests/integration/vendor.test.mjs` `T-VENDOR: build copies src unchanged, writes VERSION and FILES.sha256, vendor/check pass` and `T-VENDOR: real repo dist is vendored into both demo sites (check-vendor passes)` — pass. `npm run build` produced `build-cms OK version=1.0.0 files=31`. `node tools/check-vendor.mjs` => `check-vendor OK (2 site(s))`. Supporting Phase 1 tests present/passing in `npm test`: `tests/integration/vendor-lib.test.mjs` `T-DEPS` (exact pinned minisearch) and `T-MINISEARCH` (byte-identical, SHA-256/provenance/lockfile, ES2020 no imports/no network loading, vendor:lib regeneration). "No network beyond site origin" browser proof supported by T-DEPLOY-ROOT request-origin assertions. |
| `check-vendor` passes | **PASS** | `node tools/check-vendor.mjs` => `check-vendor OK (2 site(s))`. |

## AC evidence (Phase 5 cited rows)

| AC (Architecture.md) | Named test(s) found | Passed now / in `npm test` | Verdict |
|---|---|---|---|
| AC-01 `mountCatalogue` renders the catalogue on `sunrise-kirana` and `shree-stationery` with no console errors | `tests/browser/mount.test.mjs` "4.8 T-MOUNT..." (no console/page errors asserted); `tests/browser/deploy-root.test.mjs` "T-DEPLOY-ROOT ..." (both named sites mounted at `/`, cards+summary rendered) | Yes (T-MOUNT in 283-pass suite; T-DEPLOY-ROOT 2/2 in targeted 13-pass run) | **PASS (automated)**. Note: T-MOUNT uses a smoke page (not the two demo-site HTMLs) while T-DEPLOY-ROOT exercises both real demo sites; together they satisfy the cited criterion's intent. |
| AC-23 CSS lint passes; T-ISO-1..5 pass on both demo sites | `tests/browser/isolation.test.mjs` T-ISO-1..5 (both sites) + T-ISO-4; `npm run lint:css` | Yes (11 isolation tests pass; lint:css OK) | **PASS** |
| AC-24 `destroy()` leaves no listeners, timers, DOM nodes, classes or inline styles, and no URL state beyond 12.7 (mount/destroy part claimed by Phase 5) | `tests/browser/isolation.test.mjs` T-ISO-3 (both sites); `tests/browser/mount.test.mjs` T-MOUNT destroy assertions | Yes | **PASS (mount/destroy part)**. T-URL-BROWSER (URL-state/browser close behavior) is Phase 6. |
| AC-27 exact dependency; vendored file byte-identical; provenance/licence/hash verify; no CDN/network import; CMS works with no network beyond the site origin (distribution part claimed) | `tests/integration/vendor-lib.test.mjs` T-DEPS, T-MINISEARCH (5 tests); `tests/integration/vendor.test.mjs` T-VENDOR (2 tests); `tests/browser/deploy-root.test.mjs` T-DEPLOY-ROOT same-origin request assertions | Yes | **PASS (distribution/runtime-origin part evidenced)** |
| AC-29 Root deployment passes the browser suite on two distinct origins; all CMS requests same-origin and root-relative; manual GitHub Pages and custom-domain checklist executed by you and recorded | `tests/browser/deploy-root.test.mjs` T-DEPLOY-ROOT (2 sites x 2 origins) | Yes for automated part | **PASS (automated) / MANUAL (deployment checklist)** |

## Deviations from Architecture.md

- **Observation (non-blocking, wording):** AC-29 row text says "passes the browser suite on two distinct origins"; Phase 5 step 5.6 specifies "the smoke suite runs on both". The implemented `T-DEPLOY-ROOT` runs a smoke render on both sites on `localhost` and `127.0.0.1` and asserts same-origin/root-relative/no-prefix/no-other-origin requests plus required CMS/config/data requests — which satisfies step 5.6 and the automated deployment properties. It is not a run of the full browser suite. Recorded for architect awareness; not treated as FAIL because step 5.6/Phase 5 acceptance define the automated scope.
- **Observation (non-blocking, evidence mapping):** AC-01's Architecture table maps to T-MOUNT; T-MOUNT mounts a smoke page (sunrise-kirana data) rather than the two demo-site HTMLs. T-DEPLOY-ROOT does mount both real demo sites. No code/spec change; evidence is combined.

No Architecture.md / Instructions.md changes observed since `phase-4-ready` (diff empty).

## Assumptions

- The audit relied on the current machine's Playwright Chromium install (used successfully by browser tests: 13/13 pass including isolation and deploy-root). This is an environment fact observed now, not a fabricated result.
- `npm test` (`node --test`) includes the browser tests in this repo configuration, consistent with the 283-pass total and the targeted 13-pass browser/integration rerun.

## Open questions

- None blocking. (G5 visual review and AC-29 manual deployment checklist remain person actions.)

## Manual items for a person

- **Gate G5 (user visual review):** review the screenshots in `build/` (`sunrise-kirana-360.png`, `sunrise-kirana-1280.png`, `shree-stationery-360.png`, `shree-stationery-1280.png`) and/or view both demo sites; confirm visual acceptability. Not recorded as passed by this audit.
- **AC-29 manual:** execute and record the GitHub Pages and custom-domain deployment checklist (`docs/deploy-check.md` per Architecture/Instructions) on a real deployment. Not executed here.
- **Real device / real deployment:** not run (environment-appropriate; manual by instruction).

PHASE 5: READY
