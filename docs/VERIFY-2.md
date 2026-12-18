# VERIFY-2 — Phase 2 independent verification (2026-12-18)

Auditor run: commands below were run fresh in this session; `docs/PROGRESS.md` claims were
checked against test files and repository state, not trusted. Phase 2 scope is
`Instructions.md` Phase 2 (steps 2.1–2.12): core logic (DOM-free), `cms/src/core/*` + unit tests.

## Commands run now (measured)

| Command | Result |
|---|---|
| `npm test` | 180 pass / 0 fail / 0 skipped (`node --test`) |
| `npm run test:unit` | 146 pass / 0 fail |
| `npm run test:integration` | 34 pass / 0 fail |
| `npm run lint:source` | OK (12 files) |
| `npm run lint:css` | OK (0 files) |
| `git status` / `git status --porcelain` (before edits) | clean / empty |
| `node tools/commit-step.mjs status 2` | branch main; 0 uncommitted; tags none; commits as listed under Independent checks |
| `git diff phase-1-ready..HEAD -- package.json package-lock.json Architecture.md Instructions.md` | exit 128 `fatal: bad revision 'phase-1-ready..HEAD'` (tag absent; see Independent checks) |
| `git diff 8ed0e50..HEAD -- package.json package-lock.json Architecture.md Instructions.md` (fallback vs Phase 1 commit) | `package.json` scripts block only; no dependency or lockfile change; `Architecture.md`/`Instructions.md` Revision 2.4 → 2.5 (see Deviations) |

No Phase 2 exit/test command lists `npm run validate -- sites/<name>` or a generator run
(those are Phase 3); the demo sites currently contain only `.gitkeep` placeholders.

## Exit conditions (Instructions.md Phase 2)

| Item | Verdict | Evidence |
|---|---|---|
| Green unit suite | PASS | `npm run test:unit` 146/146; `npm test` 180/180 (unit + integration) |
| Lint green | PASS | `lint:source` OK (12 files); `lint:css` OK (0 files) |
| AC-to-test mapping written into `docs/PROGRESS.md` | PASS | Phase 2 AC map present; every mapped test name was found by searching `tests/` and passing in the runs above |
| Gate: user confirmation | MANUAL | Not recorded as passed by the agent. Per the Automation override in `AGENTS.md` this gate is replaced by this `/phase-verify 2` plus the architect's review of the pushed repository; that human review is pending and does not block READY here |

## Acceptance items (Instructions.md Phase 2; Architecture.md AC rows)

Scoped exactly as Instructions.md scopes them; later-phase remainders are listed under Known gaps, not claimed.

| AC | Verdict | Evidence (test file + test name, all passing above) |
|---|---|---|
| AC-03 | PASS | `tests/unit/dataset.test.mjs` "visibility matrix + counts + orphans (E-01..E-05, E-12, E-13, E-25)"; `tests/unit/guards.test.mjs` "G-08/G-09: bad products excluded, bad optional fields dropped, qty never copied", "G-10/G-11: stock file-level defects and entry exclusion" |
| AC-04 (data part) | PASS | guards/dataset tests above assert input `qty` is never copied into eligible records; `tests/unit/search.test.mjs` "hits carry only id and score (storeFields empty, 8.4)"; `tests/unit/invalid-fixtures.test.mjs` schema rejection of `stock-qty-present.json`. DOM/console parts are Phase 4 (T-MOUNT), not claimed |
| AC-05 (function part) | PASS | `tests/unit/architecture.test.mjs` "T-ARCH: cms/src satisfies R1-R6 (Architecture.md 2.4, AD-27, AC-05, AC-33)", "T-ARCH: search.js is the only importer of the vendored library (AC-05)" plus R2/R5 self-tests; `tests/unit/search.test.mjs` storeFields/chunked-build tests against the real vendored MiniSearch. T-SEARCH-UI parts are later-phase, not claimed |
| AC-06 | PASS | `tests/unit/search.test.mjs` "T-NORM", "T-TOKEN", empty/punctuation bypass, recorded golden orders for pinned 7.2.0 (identical docs, maple, more-fields, exact-over-prefix, AND across tokens/fields, accents/apostrophes/hyphen/parent), "query cap: 8 tokens max, 40 chars per token, duplicates removed" |
| AC-07 (function part) | PASS | `tests/unit/query.test.mjs` "T-FILTER: category filter includes children and __other, ANDs with text (8.7)" (zero-match asserts `total` 0 with `matchesIgnoringCategory` 2). Zero-result hint UI is Phase 4, not claimed |
| AC-08 | PASS | `tests/unit/query.test.mjs` "T-FILTER: availability filter is a pure status filter (8.7)" (`statusesPresent` exactly the statuses present). Chip rendering is Phase 4 UI; its data source is covered here |
| AC-09 | PASS | `tests/unit/search.test.mjs` "T-RANK: equal scores resolve by name then id, identical for shuffled input (8.6)"; `tests/unit/query.test.mjs` auto/explicit sort and price/name tie-break tests |
| AC-11 | PASS | `tests/unit/freshness.test.mjs` "getFreshness: every deterministic row of 9.7" (exactly 36 h fresh, 36 h + 1 s stale), missing/invalid table, 5-minute future-tolerance boundary, threshold fallbacks; `tests/unit/i18n.test.mjs` asserts `staleBanner` = exactly `Stock information may be out of date.`. Banner rendering is Phase 4 UI, not claimed |
| AC-16 (config part) | PASS | `tests/unit/config.test.mjs` "minimal valid config takes every documented default (6.2)", mandatory-failure fatal tests, "a mandatory failure never yields a default dataset location (AD-26)", optional-key fallback, `imageOrigins` filtering, "sections are isolated and freshly copied (AD-27)". Loader wiring (T-LOAD-*) is Phase 4, not claimed |
| AC-17 | PASS | `tests/unit/architecture.test.mjs` "T-ARCH: no 'shard' token in cms/src, schemas, fixtures or sites (AC-17)" + R7 self-test; auditor grep of `docs/` found `shard` only in deferral/absence mentions (PROGRESS lines 6, 51; `docs/contract-v1.md` line 43). Limitation in Deviations |
| AC-20 (function part) | PASS | `tests/unit/images.test.mjs` validate/resolve/buildImageSources tests: traversal, protocol-relative, relative, query bases rejected; https requires exact allow-listed origin; 16-hex ids, allow-listed widths, `.webp` only |
| AC-22 | PASS | `tests/unit/format.test.mjs` "T-PRICE (6.14): exhaustive cents 1..1,000,000 keep exact digits", seeded 2,000-value sample, invalid prices format to empty/never rounded; `tests/unit/guards.test.mjs` price rule + exclusion; `tests/unit/dataset.test.mjs` 3-decimal exclusion, boundary prices (E-09, E-10) |
| AC-33 (core part) | PASS | `tests/unit/architecture.test.mjs` R6 test + "T-ARCH self-test R6: reading config machinery or whole config objects fails"; `tests/unit/config.test.mjs` AD-27 section isolation. `ui/*`/`app.js` enforcement is Phases 4/5 (those files do not exist yet) |

## Independent checks

- **Step commits — DEVIATION (pre-automation history, flagged for architect):** `node tools/commit-step.mjs status 2` reports "phase 2 steps with a commit: none" and "verified phases (tags): none", "previous phase verified (phase-1-ready): NO". `git log` shows only: `010976f first commit`, `8ed0e50 Implementing Phase 1`, `41a58f0 Phase 2 Implemented`, `84afa64 chore(setup): Automation kit`, `4d2766a chore(phase2-closeout): Phase 2 record and line-ending normalisation`. There are no `step(2.1)`…`step(2.12)` commits: Phase 2 landed as bulk commits by the user before the automation kit existed. All twelve steps' files are present (`cms/src/core/{contract,config,guards,format,i18n,images,freshness,dataset,search,query,state}.js` plus unit tests) and pass, but the per-step commit history required by the Automation override does not exist for this phase. This is not an Instructions.md Phase 2 exit condition; it is recorded here for the architect's review rather than hidden.
- **`git status` clean:** PASS at verification start (0 uncommitted files).
- **Dependencies / protected docs since previous phase tag:** the prescribed diff cannot run (no `phase-1-ready` tag, exit 128 above). Fallback diff against the Phase 1 commit `8ed0e50` shows: no change to `dependencies`/`devDependencies`/`package-lock.json` (package.json change is the `scripts` block only, ignored per instructions); `Architecture.md`/`Instructions.md` changed Revision 2.4 → 2.5, which is the user-approved Q2 wording fix (PROGRESS Q2 RESOLVED; both document status lines). No other dependency or specification change found.
- **Tracked generated files:** PASS — `git ls-files` = 169 tracked files, none under `build/` or `node_modules/`.
- **AC test naming:** PASS — every AC above was searched in `tests/`; a named test exists for each at its Phase 2 scope and passed in the fresh runs. No AC claim rests on PROGRESS alone.

## Deviations from Architecture.md

- **10.3 `validateImagesBase` `pageOrigin`:** the pseudocode never uses `pageOrigin`; the implementation adds a same-origin allowance (absolute https base whose origin equals `pageOrigin` passes even with an empty allow-list) on top of the allow-list rule. Recorded implementation decision (step 2.6); same-origin only, covered by `tests/unit/images.test.mjs`.
- **5.4 `PATTERN.dataFile`:** listed but defined nowhere else; implemented as the `paths.data`/`originPath` pattern with a parity test. Open question Q3.
- **AC-17 test scope:** R7 scans `cms/src` (vendored file exempt), `schemas`, `fixtures`, `sites`, but not documentation, so the deferral-note exception for documentation is unenforced by test (manual grep above found only deferral/absence mentions).
- **AD-27 (AC-33) scope:** R6 covers `core/*` only; `ui/*` and `app.js` enforcement lands in Phases 4/5. Those files do not exist in Phase 2.
- **8.6 golden orders:** asserted orders are the recorded MiniSearch 7.2.0 score orders probed for the test doc sets; per AD-09 no absolute name>brand>category field ordering is claimed or enforced (the narrative probe in 8.6 ranked a different set first for one query).
- **Workflow (not Architecture):** missing `step(<id>)` commits and missing `phase-1-ready` tag — see Independent checks.

## Assumptions

Recorded in `docs/PROGRESS.md` implementation decisions and confirmed against tests: config issue/error result shapes (2.2); guard scope limited to G-01..G-11 with CR rules L1-only (2.3); format fallback/cache/bool-string handling (2.4); i18n empty-value fall-through and plural rule (2.5); image-base pageOrigin allowance and defensive re-checks (2.6); freshness non-finite clock → `invalid` (2.7); dataset category container shapes, first-wins/`__other`, undeclared attributes kept for the Phase 4 dialog, diagnostics capped at 200 (2.8); search index input mapping with fallbacks, first-wins duplicate ids, abort error (2.9); query third options object `{defaultSort, locale}` and WeakMap text-hit cache (2.10); state `historyAction` pure-diff semantics (2.11); contract constants shallow-frozen, `CONFIG_DEFAULTS` has no data location (2.1); architecture rules R1–R7 on the Acorn AST (2.12).

## Open questions

- Q1 (non-blocking): connected model and usable context window (whether preloading `Architecture.md` is worthwhile). On-demand reading retained meanwhile.
- Q3 (non-blocking): intended meaning of §5.4 `dataFile` pattern (see Deviations). Adjust in the step that first consumes it if a distinct meaning was intended.
- Q2 is RESOLVED (Revision 2.5 wording fix); no action remains.

## Manual items for a person

- Architect review of the pushed repository (the Automation-override replacement for the Phase 2 user-confirmation gate), including the workflow-history deviation noted above. Never recorded as passed by the agent.
- Later-phase human checks are not Phase 2 items and are not claimed here: viewing the working catalogue (Gate G4, Phase 4), real-device and real GitHub Pages deployment checks (Phases 7/8).
- Outstanding Phase 0 manual TUI item (`/phase-plan` live invocation) remains a user item in PROGRESS; it does not affect Phase 2 acceptance.

## Known gaps (later phases; not claimed, not blocking Phase 2 scope)

AC-04 DOM/console (T-MOUNT), AC-05 T-SEARCH-UI (never-DOM, no network per keystroke), AC-07 zero-result hint UI, AC-08 chip rendering, AC-11 banner rendering, AC-16 loader wiring (T-LOAD-*), T-URL-HIST-2/5 browser-level history behaviour, AD-27 for `ui/*`/`app.js`: Phases 4–6 as scoped in Instructions.md.

PHASE 2: READY
