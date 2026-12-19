# Phase 7 verification (audit)

**Auditor:** OpenCode (fresh session). **Date:** 2026-12-19. **Branch:** `main`. **Worktree:** clean at audit start (`git status --short` empty).  
**Scope:** Phase 7 only (Steps 7.1–7.5). This is an audit, not an author report. Numbers below come from commands run in this session, except where a committed artifact is cited.

## Source of truth read

- `Instructions.md` Phase 7 section (steps 7.1–7.5, tests/acceptance/exit, 520–620) and Phase 7 acceptance/exit: "AC-31, AC-34 (reported against the budget), AC-26 (automated part). Misses are reported with the 14.5 options, not applied. Exit conditions: results file complete; the user is told every miss. Gate G7."
- `Architecture.md` AC rows AC-26 (2373), AC-31 (2378), AC-34 (2381), and 14.2/14.3/14.5/14.7 (2321–2365) for targets/method/named perf tests.

## Commands run (this session)

| Command | Result (key numbers) |
| --- | --- |
| `npm test` | **PASS** — `tests 344 / pass 344 / fail 0` (duration ~36.6s) |
| `npm run lint:source` | **PASS** — `lint:source OK (22 files)` |
| `npm run lint:css` | **PASS** — `lint:css OK (1 file)` |
| `npm run validate -- sites/sunrise-kirana` | **PASS** — `validate: OK (0 errors, 0 warnings)` |
| `npm run validate -- sites/shree-stationery` | **PASS** — `validate: OK (0 errors, 0 warnings)` |
| `npm run test:perf` | **RAN (exit 0).** Wrote `build/perf/perf-runs.json` and `build/perf/perf-summary.json`. Summary: `verdicts=49 misses=10` (see AC-31). Harness reports; it never fails on a missed budget (per spec/AGENTS). |

Fresh perf run (this audit) miss summary (same categories as committed report, small numeric variance expected across runs):
- `index longest task ms (P4)` count=500 actual=155 target=100
- `cls (P4)` count=500 actual=0.14 target=0.01
- `index longest task ms (P4)` count=5000 actual=220 target=100
- `render ms (P6 <=1.5x)` count=5000 actual=157.8 target=150
- `cls (P4)` count=5000 actual=0.14 target=0.01
- `index longest task ms (P4)` count=10000 actual=336 target=100
- `render ms (P4)` count=10000 actual=132.3 target=100
- `render ms (P6 <=1.5x)` count=10000 actual=235 target=150
- `cls (P4)` count=10000 actual=0.14 target=0.01
- `payload gzip B` count=all actual=68987 target=60000

## Independent checks

| Check | Result | Evidence |
| --- | --- | --- |
| Phase 7 step commits present (7.1–7.5) | PASS | `git log --oneline -n 8`: `bf61d48 step(7.1)`, `5f448ab step(7.2)`, `087b824 step(7.3)`, `cf55885 step(7.4)`, `2722336 step(7.5)` (+ `828f853 phase(6): verified READY`) |
| `git status` clean | PASS | `git status --short` empty (before and after `npm run test:perf`; perf writes only under `build/perf/` which is untracked) |
| `package.json` / `package-lock.json` / `Architecture.md` / `Instructions.md` unchanged since `phase-6-ready` (ignoring scripts block) | PASS | `git diff --name-only phase-6-ready..HEAD -- ...` shows only `package.json`; diff is a single scripts-block addition: `+    "test:perf": "node tools/perf-run.mjs",`. No dependency changes. No Architecture/Instructions changes. |
| No tracked file under `build/` or `node_modules/` | PASS | `git ls-files -- build node_modules` empty |
| Perf marks (step 7.1): only the 14.3 names exist | PASS | `cms/src/app.js` emits exactly 6 marks: `cms:mount-start` (149), `cms:first-render` (670), `cms:data-fetched` (723), `cms:parsed` (724), `cms:index-ready` (791), `cms:manifest` (893). `grep -rn "performance.mark" cms/src` = no direct `performance.mark` calls (marks go through `markPerf`). No other `cms:*` mark names in source. Matches 14.3 list exactly. |
| Generator twice byte-identical (hygiene example) | NOT RUN | Not a Phase 7 exit condition (Phase 7 exit = "results file complete; the user is told every miss. Gate G7"). The general instruction cites it as an example; Phase 3/5 covered generation idempotency and no Phase 7 step changes generator logic. Recorded as not re-run. |

## Exit conditions / acceptance (Phase 7)

| Item | Status | Evidence |
| --- | --- | --- |
| 7.1 Marks: only the `performance.mark` names of 14.3 exist; nothing else added | PASS | Exactly the 6 names in `cms/src/app.js` (mount-start, manifest, data-fetched, parsed, index-ready, first-render); no other `performance.mark`/mark name in `cms/src`. |
| 7.2 T-PERF-SIZE/PARSE/INDEX(longest task<=100ms)/RENDER/E2E/CLS/DOM/PAYLOAD per 14.7, Chromium CDP throttling, profiles P4 & P6, 5 runs/case, median & p90, datasets s500/s5000/s10000 | PASS (measured & reported) | `tools/perf-run.mjs` implements P4 (CPU 4x, 150ms/1.6Mbps/750kbps) & P6 (CPU 6x same net), 5 runs, datasets 500/5000/10000, fresh context, CDP network+CPU throttling, CDP encodedDataLength, longtask/CLS observers, DOM card count. `npm run test:perf` ran in this session (exit 0) and wrote `build/perf/perf-runs.json` + `perf-summary.json` (49 verdicts). Committed report: `docs/perf-results.md`. |
| 7.3 T-PERF-SEARCH and T-PERF-FILTER: in-page benchmark of 14.3 (20 queries, 12 changes, 5 runs) | PASS (measured & reported) | `tools/perf-run.mjs` includes 20-query / 12-change / 5-run in-page benchmark importing `cms/src/core/*` against generated datasets (unthrottled in-page, as specified). Raw per-case runs recorded in `docs/perf-results.md` and `build/perf/perf-runs.json`. |
| 7.4 `docs/perf-results.md` complete (machine/Node/Chromium, settings, raw runs, medians, p90, verdict against each target, and what was not measured; architect probe figures are not results) | PASS | `docs/perf-results.md` present (committed step 7.4). Contains: environment (date, Node v26.12.1, win32 x64, CPU/RAM, Chromium 160.0.8195.19), method/settings, per-dataset raw runs + medians + p90 (and p95 for search), verdict table vs targets, Misses/findings, "What was NOT measured", raw-data locations + regenerate command. States "Measured, not assumed" and "architect's probe figures in Architecture.md 6.15 are not results". |
| 7.5 Manual items left to user: real low-end Android run (`docs/device-checklist.md`) and GitHub Pages checks (`docs/deploy-check.md`); checklists written and recorded as pending | PASS (checklists present; execution MANUAL) | `docs/device-checklist.md` and `docs/deploy-check.md` exist, both marked **"PENDING USER EXECUTION. No result is fabricated."** Deploy checklist includes 15.6 publication visibility checks (a)–(c). No fabricated results. |
| Acceptance AC-31 (performance measured and reported for 500/5,000/10,000 against 14.2, including misses) | PASS (reported; misses present) | Evidence: `docs/perf-results.md` + `npm run test:perf` run (this session) + `build/perf/perf-summary.json`. Misses are reported (10 in this run; same categories as committed report): index long-task P4 over budget at 500/5000/10000, CLS P4 0.14>0.01 at all sizes, render over budget at 10000 (P4/P6) and 5000 (P6), payload gzip 68987 B > 60000 B target (under 80k hard limit). No target claimed met without measured number; misses not hidden. No D-16 fallback applied. |
| Acceptance AC-34 (CMS gzip payload reported against the budget) | PASS (reported) | Payload gzip reported: 68987 B (cms/dist total) vs 60k target / 80k hard limit (MISS vs target, under hard limit) in both committed report and fresh run. |
| Acceptance AC-26 (automated part): ES2020/no banned API; feature check works with stubbed globals | PASS | `npm test` 344/344 pass (includes lint/architecture/compat guards); `npm run lint:source` OK (22 files); `npm run lint:css` OK (1 file). F-01 stubbed-globals/fetch-removed covered by `tests/integration/app.test.mjs` ("4.3/F-01... E_BROWSER_UNSUPPORTED...") and `tests/browser/failure-modes.test.mjs` ("6.5 F-01 feature check with fetch removed..."), both in the passing suite. (Manual device checklist remains MANUAL.) |
| Exit: results file complete; the user is told every miss. Gate G7. | PASS (results complete; misses reported) / MANUAL (Gate G7) | `docs/perf-results.md` complete. Misses are listed in the report and in this audit. Gate G7 (user decision on misses/fallbacks) is a person gate — not recorded as passed. |

## Deviations from Architecture.md

- **None affecting Phase 7 acceptance/exit.** No D-16 fallback implemented; no ranking/config tuning applied; no missed target hidden. Perf harness is measurement/report only (never fails on miss), as required.
- **Traceability doc stale for Phase 7 (doc consistency note, not an Architecture deviation):** `docs/ac-traceability.md` (step 6.9) still lists AC-31 and AC-34 as "Gap: Phase 7 by design" and AC-26 manual part as a Phase 8 checklist deliverable. Phase 7 has now produced the required evidence (`docs/perf-results.md`, perf run, checklists). The traceability file was not updated by Phase 7 steps (Phase 7 instructions did not require it); evidence exists regardless.
- **Perf-results "What was NOT measured" contains a minor stale phrase:** it says "Phase 8 writes the checklists" for deploy-check, but `docs/deploy-check.md` was written in Phase 7 step 7.5 (and exists). I did not edit `docs/perf-results.md` (not an allowed file for this audit).

## Assumptions

- A fresh `npm run test:perf` run produces small numeric variance vs the committed `docs/perf-results.md` (expected; machine load/timing). The committed `docs/perf-results.md` (step 7.4 artifact) is the authoritative reported record; the fresh run confirms the harness runs and reproduces the same miss categories. Both are reported.
- "AC has a named test that passes" (audit instruction 3): for AC-31/AC-34 the spec-defined evidence is the T-PERF-* perf harness (`tools/perf-run.mjs`, `npm run test:perf`) + `docs/perf-results.md` (a measurement/report, not a node:test that fails on miss, per 14.5/AGENTS). No node:test named `T-PERF-*` exists; this matches the spec/AGENTS design. AC-26 automated part is covered by named passing tests in `npm test` (lint/architecture + F-01 cases).
- Generator-twice-byte-identical was not re-run (not a Phase 7 exit condition; no generator change in Phase 7).

## Open questions

- The 10 measured misses (index long-task P4, CLS P4, render at 5000/10000, payload gzip 68987 B over 60k target but under 80k hard limit) require the user's Gate G7 decision. 14.5 options apply (design review; D-16 contingencies only with user approval). No fallback applied.
- Real-device and real-deployment measurements remain pending (manual checklists).

## Manual items for a person (do not block READY)

- **Gate G7 (user):** review `docs/perf-results.md` misses and decide accept / design review / (only with approval) D-16 fallback. Agent must not apply fallback.
- **`docs/device-checklist.md`:** real low-end Android run (model/Android/browser recorded), perceived mount/search/jank, compare vs P6 (1.5× rule) — PENDING USER EXECUTION.
- **`docs/deploy-check.md`:** real GitHub Pages / custom-domain checks including publication visibility checks (a)–(c) and cache/304 behaviour — PENDING USER EXECUTION.
- **AC-26 manual part:** oldest-available-device checklist execution/record (user).
- **Publication visibility / GitHub Pages behaviour:** not measurable locally (verification item per 15.6).

PHASE 7: READY
