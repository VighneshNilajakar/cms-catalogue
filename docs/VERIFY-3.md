# VERIFY-3 — Phase 3 independent verification (2026-12-18)

Auditor run: every number below was produced by a command run fresh in this session;
`docs/PROGRESS.md` claims were cross-checked against those runs, test files and
repository state, not trusted. Phase 3 scope is `Instructions.md` Phase 3
(steps 3.1–3.6): generator core, seed datasets, dummy images, performance sets,
scenario fixtures, and the dev server.

## Commands run now (measured 2026-12-18)

| Command | Result |
|---|---|
| `npm test` | 214 pass / 0 fail / 0 skipped |
| `npm run test:unit` | 150 pass / 0 fail |
| `npm run test:integration` | 64 pass / 0 fail |
| `npm run lint:source` | OK (12 files) |
| `npm run lint:css` | OK (0 files) |
| `npm run validate -- sites/sunrise-kirana` | OK (0 errors, 0 warnings) |
| `npm run validate -- sites/shree-stationery` | OK (0 errors, 0 warnings) |
| `node tools/gen-data.mjs --site sunrise-kirana --out build/verify3/a --staging build/verify3/stage-a`, then same to `b` | both "datasetVersion 1, 29 file(s) written"; `git diff --no-index --stat build/verify3/a build/verify3/b` empty (byte-identical); `build/verify3/a` validates 0/0; `a/data`+`a/img` also identical (`git diff --no-index` empty) to the committed `sites/sunrise-kirana/data`+`img` |
| `node tools/gen-data.mjs --site shree-stationery --out build/verify3/c --staging build/verify3/stage-c` | datasetVersion 1, 29 files; `data`+`img` byte-identical to committed `sites/shree-stationery/` |
| `node tools/gen-data.mjs --count 10000 --out build/verify3/perf10000 --staging build/verify3/stage-perf10000` + `npm run validate -- build/verify3/perf10000` | published (29 files); validate OK 0/0; generated manifest catalog count 10000, stock count 9794 (read from the generated manifest) |
| `npm run validate -- fixtures/scenarios/fresh` | OK (0 errors, 0 warnings) — a validator-valid scenario |
| `npm run validate -- fixtures/scenarios/manifest-bad-json` | FAIL (1 error, `PARSE`) exit 1 — exactly its labelled intentional-invalid classification |
| `git status --short` (before edits) | clean (0 uncommitted files; `build/` scratch is git-ignored) |
| `node tools/commit-step.mjs status 3` | branch main; 0 uncommitted; tags `phase-2-ready`; previous phase verified yes; steps 3.1–3.6 done |
| `git diff phase-2-ready..HEAD -- package.json package-lock.json Architecture.md Instructions.md` | only the `package.json` `serve` script line (stub → `node tools/serve.mjs`); no dependency, lockfile or specification change |

## Exit conditions (Instructions.md Phase 3)

| Item | Verdict | Evidence |
|---|---|---|
| Green | PASS | `npm test` 214/214 (unit 150, integration 64); `lint:source` OK (12 files); `lint:css` OK (0 files) — all run fresh above |
| Data regenerated twice with identical output | PASS | T-GEN byte-identical test passed fresh, plus auditor CLI runs: two fresh `sunrise-kirana` generations byte-identical to each other and to the committed site `data/`+`img/`; fresh `shree-stationery` generation byte-identical to the committed site |
| `PROGRESS.md` updated | PASS | Phase 3 exit result and Phase-log row present; its headline numbers (214 pass, both lints OK, both sites 0/0) match the fresh runs above |
| Gate: user confirmation | MANUAL | Not recorded as passed by the agent. Per the Automation override this gate is replaced by this `/phase-verify 3` plus the architect's review of the pushed repository; that human review is pending and does not block READY here |

## Acceptance items (Instructions.md Phase 3; Architecture.md AC-36 row)

| Item | Verdict | Evidence |
|---|---|---|
| Both demo sites validate | PASS | Fresh `npm run validate -- sites/sunrise-kirana` and `-- sites/shree-stationery`: OK (0 errors, 0 warnings) each; fresh test "seed: both demo sites validate with the pre-publication validator (0 errors, 0 warnings)" |
| Every non-intentionally-invalid scenario validates | PASS | Fresh test "scenarios: every 14.8 folder exists, is labelled, and validates exactly as classified" (28 roots; 10 validator-valid, 18 labelled intentionally invalid in `fixtures/scenarios/README.md`); auditor spot-checks: `fresh` OK 0/0, `manifest-bad-json` PARSE fail exit 1 as labelled |
| AC-36 (generator and validator part) | PASS at Phase 3 scope | Architecture AC-36 row names tests T-GEN-*, T-VALIDATE-*, T-LOAD-*, T-REFRESH-*, T-ARCH, manual. Phase 3 scope is the generator+validator part: fresh T-GEN tests (staged candidate incl. manifest validated before publish; broken hash/count/orphan candidates fail and leave destination byte-identical; manifest written last; previous-snapshot retention; datasetVersion rises only on data change) and T-VALIDATE CR-01..CR-13 tests all pass. T-LOAD/T-REFRESH (Phases 4/6), T-ARCH (Phase 2, still green) and the manual 15.6 visibility checks are later-phase remainders, not claimed here. No test file contains the literal string "AC-36" (auditor grep of `tests/`); the mapping above is the AC row's own test list — recorded here rather than silently assumed. |

## Step deliverables (Instructions.md Phase 3, steps 3.1–3.6)

| Step | Verdict | Evidence (test names, all passing in the fresh runs) |
|---|---|---|
| 3.1 Generator core | PASS | `tests/integration/gen-data.test.mjs`: "T-GEN: staged candidate passes the validator before anything reaches the destination, destination then validates", "T-GEN: byte-identical on a second run (fresh destinations and same destination)", "T-GEN: manifest is written after the hashed files it references (6.3.1 operation 4)", "T-GEN: deliberately broken candidates fail validation and leave the destination byte-identical" (hash/count/orphan tampers), "T-GEN: previous-snapshot files are retained; datasetVersion rises only when data changes", "T-GEN: built-in minimal site datasets generate valid snapshots"; `tests/unit/rng.test.mjs` determinism tests. Code follows the 6.3.1 operations in order (stage incl. manifest → subprocess-validate staging → publish hashed files/images then manifest last; failure writes nothing). |
| 3.2 Seed datasets | PASS (with recorded assumption, see Deviations) | `tests/integration/gen-seed.test.mjs`: both sites validate 0/0; 60 catalogue products each (auditor-read committed `sunrise-kirana` manifest: catalog count 60, stock 53); valid 17.1 demo cases embedded; scenario-only cases (E-08, E-12, E-13, E-19, E-25, E-26) absent; per-site configs valid with mandatory `paths.data`. |
| 3.3 Images (10.7) | PASS | `tests/integration/gen-images.test.mjs`: imageId follows 10.1 (first 16 hex of SHA-256(svg + profile)) and renders deterministically; 12 square WebP placeholders per site at 300 and 800; sharing de-duplicates storage (E-22); some demo products deliberately imageless (E-07); invalid image ids occur only in scenario fixtures. |
| 3.4 Performance sets | PASS | `tests/integration/gen-perf.test.mjs`: builder deterministic with realistic text (14.1); s500 through the staged pipeline validates; s10001 rejected with CR-05 publishing nothing; CLI `--count 500` publishes a valid site root. Auditor additionally generated s10000 fresh through the CLI pipeline and validated it 0/0 (manifest catalog count 10000). s5000 uses the same count-parameterised CLI path, bracketed by the s500 test and the auditor s10000 run; it was not separately generated. Perf output is under `build/` and untracked. |
| 3.5 Scenarios (14.8) | PASS | `tests/integration/gen-scenarios.test.mjs` (5 tests): every 14.8 folder exists, is labelled in the README and validates exactly as classified; freshness scenarios ship the fixed 9.7 instant; version-change/manifest-only-update alt manifests consistent; race/empty/invalid-records/images fixtures carry their intended defects; regeneration byte-identical and CLI `--scenario` works. 28 roots (`SCENARIO_NAMES`); intentionally invalid ones are labelled never-publication-inputs. |
| 3.6 Dev server (15.5, 14.3) | PASS | `tests/integration/serve.test.mjs` (7 tests): site root served at `/` with JSON MIME and manifest revalidation headers; hashed data/images `max-age=600` and gzip round-trip; manifest-vs-hashed cache helper; traversal/missing 404 without leaking, HEAD works; `?cmsAlt=1` alternates manifests (missing alt 404s); CLI spawn serves and exits on SIGTERM; programmatic `close()` drains cleanly and is idempotent. Imports are Node built-ins only (`node:http`, `node:zlib`, `node:fs`, `node:crypto`, `node:path`, `node:url`) — no third-party dependency. |

## Independent checks

- **Step commits:** PASS — `git log` and fresh `commit-step.mjs status 3` agree: one `step(<id>)` commit per step, 3.1 `a705a40` … 3.6 `6a6fa29`, directly on top of `phase(2): verified READY` (`60b48ad`, also the `phase-2-ready` tag target verified by `git rev-parse`).
- **`git status` clean:** PASS at verification start (0 uncommitted files).
- **Dependencies / protected docs since previous phase tag:** PASS — diff since `phase-2-ready` touches only the `package.json` scripts block (`serve` stub → `node tools/serve.mjs`, explicitly ignored per verify instructions); `dependencies` remains exactly `{minisearch: 7.2.0}`, devDependencies exactly the four pins, `package-lock.json`, `Architecture.md` and `Instructions.md` unchanged.
- **Tracked generated files:** PASS — `git ls-files build node_modules` is empty (perf sets and auditor scratch stay in git-ignored `build/`).
- **AC test naming:** PASS at Phase 3 scope as itemised in the acceptance table: every claimed test was found by searching `tests/` and passed in the fresh runs. The one naming nuance (no literal "AC-36" string in tests; AC-36's own row names T-GEN/T-VALIDATE) is stated openly above.

## Deviations from Architecture.md

- **Seed size reading (ASSUMPTION A-02, flagged for the architect):** Architecture 14.1 tabulates the seed as "60 (plus edge cases)" and Instructions step 3.2 says "60 products plus the demo cases of 17.1". The implementation instead holds exactly 60 catalogue records per demo site with the valid 17.1 demo cases embedded inside those 60, and the seed tests assert that reading. A literal "60 + cases" reading would give larger seed files. This does not affect any Phase 3 acceptance item as scoped (both sites validate; AC-36 generator/validator part), but the architect should confirm or correct the reading.
- **AC-36 test naming:** covered in the acceptance table — no test literally names AC-36; coverage rests on the T-GEN-*/T-VALIDATE-* tests that the AC-36 row itself lists.
- **Dev-server manifest cache (ASSUMPTION A-06):** Architecture 14.3 describes GitHub-Pages-like headers as "600 s cache; manifest revalidated". The dev server sends `public, max-age=600` for hashed data/images and ordinary files and `no-cache` for both manifests, so the manifest is always revalidated (consistent with the `cache: "no-cache"` manifest fetch in 7.3); the literal "600 s" is not applied to the manifest itself.
- **Alt-data hook (ASSUMPTIONS A-03/A-05):** 15.5 requires a test hook to alternate datasets without specifying a mechanism. Implemented as `GET /data/manifest.json?cmsAlt=1` serving `data/manifest.alt.json` (404 if absent), with `version-change`/`manifest-only-update` carrying the alternate manifest and its files in the same root. Phase 4/6 loader tests will consume this contract.
- **Validator invocation form:** Instructions Phase 3's test line writes `npm run validate -- sunrise-kirana`; the validator takes a site-root path (step 1.5 contract), so this verification ran the path form `sites/<name>` as instructed for `/phase-verify`.
- **Scenario classification nuances (ASSUMPTION A-04):** `config-missing` validates at L1 (validator treats config as optional) while remaining a runtime config-fetch failure fixture; `images/invalid-base` validates (https base is schema-valid) while the runtime allow-list rejects it. Both are labelled in `fixtures/scenarios/README.md`; the other 18 invalid scenarios fail validation as classified.
- **Publish config copy (ASSUMPTION A-01):** the staged snapshot includes a `config/` copy for validation; on publish the config is copied to the destination only when missing (config is site source, not published data; Instructions operation 4 names `data/`/`img/`).
- **Coverage note (3.4):** s5000 was not separately generated by the tests or this audit; s500 (test) and s10000 (auditor CLI run) bracket the same `--count` code path.

## Assumptions

Recorded in `docs/PROGRESS.md` (steps 3.1–3.6) and cross-checked against code/tests in this run: deterministic fixed timestamps by default (`lastSyncAt` = the 6.3 example instant, `publishedAt` = +168 s same offset) so reruns are byte-identical, both overridable on the CLI (3.1); `datasetVersion` auto-increments only when a hashed file name or the images block changes vs the destination manifest (3.1); destination `config/` copied only when missing (A-01, 3.1); 60-total embedding seed reading (A-02, 3.2); alt scenario representation and fixed-instant freshness scenarios distinguished by the injected test clock (A-03/A-04, 3.5); alt hook query form and manifest `no-cache` headers (A-05/A-06, 3.6); on Windows the CLI SIGTERM test exercises spawn/serve/shutdown while the programmatic draining `close()` is the tested clean-shutdown path (3.6).

## Open questions

- Seed-size literal reading ("60 plus edge cases" vs embedded 60 total) — for the architect (see Deviations). Non-blocking for Phase 3 acceptance as scoped.
- Alt-hook contract (`?cmsAlt=1`) and manifest `no-cache` header — implemented and tested, recorded as assumptions for architect ratification before Phase 4/6 loader tests build on them.
- Q1 (non-blocking, carried over): connected model and usable context window; on-demand reading retained meanwhile.
- Q3 (non-blocking, carried over from Phase 2): intended meaning of §5.4 `dataFile` pattern (implemented as the `paths.data`/`originPath` pattern). No Phase 3 code consumes it differently.

## Manual items for a person

- Architect review of the pushed repository (the Automation-override replacement for the Phase 3 user-confirmation gate), including the seed-size reading flagged above. Never recorded as passed by the agent.
- Real GitHub Pages deployment and the 15.6 publication-visibility checks (a)–(c) (manifest-before-file visibility, previous-snapshot retention window, 7.6 recovery on a real deployment): manual, cannot be done from this environment, and belong to the Phase 8 deploy checklist — not Phase 3 acceptance.
- Browser-level proof of dev-server/GitHub-Pages header behaviour and loader scenario behaviour (T-LOAD-*, T-REFRESH-*, version-change end to end): Phases 4/6 automated suites.
- Outstanding Phase 0 manual TUI item (`/phase-plan` live invocation) remains a user item in PROGRESS; it does not affect Phase 3 acceptance.

## Known gaps (later phases; not claimed, not blocking Phase 3 scope)

AC-36 remainders T-LOAD-*/T-REFRESH-* and the manual 15.6 part (Phases 4/6/8); T-LIMIT-10000 browser load/search/render at 10,000 and T-IMGDIR (Phase 6 — generator+validator at 10,000 is done here); loader-level consumption of the scenario fixtures (Phases 4/6); `test:browser`/`build`/`vendor` scripts remain Phase 5 stubs.

PHASE 3: READY