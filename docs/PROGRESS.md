# Progress

## Current state
Phase: 1   Step: 1.1   Status: done
Last updated: 2026-12-13   By: OpenCode session (DeepSeek V4.1 Flash Free)
Summary: Step 1.1 done. The six schemas (`common`, `manifest`, `taxonomy`, `catalog`, `stock`, `site-config` `.v1.json`) were transcribed verbatim from Architecture.md §§6.2–6.6 by extracting the `File:`-marked JSON blocks programmatically (no manual retyping, no improvements). All six compile and meta-validate under Ajv's 2020-12 build (`ajv/dist/2020.js`, strict mode, `common` registered first for the URN `$ref`s); unknown-key rejection (`additionalProperties: false`) and the single-file 10,000 caps (AD-15) are asserted. New test `tests/unit/schemas.test.mjs`: 3/3 pass via `node --test`. Both lints run (still Phase 0 stubs, exit 0; replaced in steps 1.6/1.7). Nothing committed.

## Next step
Step 1.2 — Canonical JSON and hashing (`tools/lib/canonical.mjs`, AD-40, Architecture.md 6.1). Pin the canonical key-order definition against §6.1 with known-answer SHA-256 tests before any fixture hashes depend on it. Run its tests and both lints, update this file, stop.

## Phase log
| Phase | Status | Date | Tests (unit/int/browser) | Notes |
|---|---|---|---|---|
| 0 | in progress | 2026-12-13 | n/a | Steps 0.1–0.7 all complete (including 0.4a `cms/VERSION` = `1.0.0`). Exit check 2026-12-13: all acceptance items PASS except live `/phase-plan 1` test (provider routes unreachable; manual TUI item). |
| 1 | in progress | 2026-12-13 | unit: schemas 3/3 | Step 1.1 done: six schemas transcribed verbatim, strict-compile verified. |

## AC coverage so far
None yet.

## Decisions made during implementation
Already approved by the user (`Instructions.md` 0.2), recorded here per step 0.6. These are user decisions, not implementation decisions:

- **AC-36 clarification (formerly PSC-1).** Approved wording, now in `Architecture.md` Revision 2.4: "The generator stages the complete candidate snapshot, including its manifest, validates the complete snapshot, and only then publishes it to the destination, writing the manifest last." Step 3.1 follows it; nothing in the plan claims GitHub Pages deploys files atomically or in order (6.3.1, 15.6).
- **Initial `cms/VERSION`:** `1.0.0` (step 0.4a; created and verified — file contains exactly `1.0.0`, changed only by the user thereafter).
- **Development dependency versions:** `ajv@8.20.0`, `sharp@0.35.6`, `playwright@1.66.0`, `acorn@8.19.0`, with `minisearch@7.2.0` as the runtime dependency and Node.js 20.9.0 or newer (step 0.3).

No other decisions have been made during implementation yet.

## Open questions (for the user)
- Q1 (non-blocking, step 0.5 VERIFY (c)): Which model is connected in OpenCode and what is its usable context window? If the window is at least ~3× `Architecture.md` (~55k tokens, i.e. ~165k+), adding `"Architecture.md"` to `instructions` in `opencode.jsonc` is optional. Default retained meanwhile: Architecture.md is NOT preloaded; cited sections are read on demand.

## OpenCode findings
- `opencode debug paths` works and reports: home `C:\Users\Vighnesh Nilajakar`; data `C:\Users\Vighnesh Nilajakar\.local\share\opencode`; cache `C:\Users\Vighnesh Nilajakar\.cache\opencode`; config `C:\Users\Vighnesh Nilajakar\.config\opencode`; state `C:\Users\Vighnesh Nilajakar\.local\state\opencode`; tmp `C:\Users\Vighnesh Nilajakar\AppData\Local\Temp\opencode`.
- Installed OpenCode is **v2.4.3** (V2). Schema at https://opencode.ai/config.json was fetched live and checked: V2 uses `permissions` (ordered `{action, resource, effect}` rules), `snapshots`, `instructions`, `compaction.auto` / `compaction.keep.tokens`; the deprecated V1 keys (`permission`, `bash`, `task`, `snapshot`) were not used. `opencode debug config` parses `opencode.jsonc` with: instructions `["docs/PROGRESS.md"]`, snapshots `true`, compaction `{auto:true, keep:{tokens:15000}}`, 25 permission rules, and the `shell:sudo *` deny policy.
- VERIFY (a) `instructions` loading — **passed in this session**: after the files were written, this session received both `AGENTS.md` and `docs/PROGRESS.md` as injected instructions (first heading `# Progress`). A non-interactive `opencode run` re-test could not complete: the default model route failed with HTTP 530 (11 retries) and the local `omniroute` route refused connections, so no CLI model session is currently reachable from this shell.
- VERIFY (b) `/phase-plan 0` with the `plan` agent — **not live-tested** (same provider failures). Supporting evidence: `opencode debug agents` lists `build` and `plan`; `opencode debug config` discovers the project `.opencode` directory; all four command files exist in `.opencode/commands/`. Pending manual TUI test (see below).
- VERIFY (c) context window — pending user answer (Q1 above); non-blocking, on-demand reading retained.
- Permissions design (3.3 goals in V2 syntax): reads/edits/glob/grep allowed in-project; `external_directory *` asks; shell defaults to ask, with `node`/`npm`/`npx` and bare `npm install` allowed, package-adding installs (`npm install *`, `npm i *`, `npm add *`) ask, read-only git commands allowed, `git push|reset|clean` and `rm *` ask, `curl`/`wget`/`sudo` denied in rules plus a hard `tool.use` deny policy for `sudo`.
- Custom commands use the documented V2 frontmatter (`description`, `agent: plan` where specified) with `$1` placeholders; `handoff.md` uses the read-only shell injection `` !`git status --short` ``.
- Phase 0 exit check (2026-12-13): re-verified Node, exact pins, lockfile, all 37 section-3.1 directories, `cms/VERSION`, Chromium launch, project config parsing and `.opencode` discovery — all PASS. Live `/phase-plan 1` still unverifiable from the CLI: fresh probes at exit check still returned HTTP 530 (default route) / ECONNREFUSED (local omniroute). Remaining VERIFY items are listed under *Manual items pending* and Q1.

## Stubs and known gaps
All stub scripts print a "not implemented in this phase" message and exit 0 (verified for `test` and `lint:source`; both lints re-run at step 1.1, exit 0). Step 1.1's test currently runs via `node --test tests/unit/schemas.test.mjs`; the `test:unit` script stub is wired to the real runner in a later Phase 1 step:
- `test`, `test:unit`, `test:integration`, `lint:source`, `lint:css`, `vendor:lib`, `validate` → replaced in Phase 1
- `serve` → replaced in Phase 3
- `build`, `vendor` → replaced in Phase 5
- `test:browser` → basic form replaced in Phase 5; full browser suite in Phase 6

## Manual items pending (user)
- Make the first Git commit (and every later commit) when ready; the agent does not commit unless explicitly asked or authorised.
- In the OpenCode TUI, run `/phase-plan 0` and confirm it runs with the `plan` agent and edits nothing (VERIFY (b); CLI model routes were unreachable during step 0.5).
- Answer Q1 (connected model and usable context window) when convenient.

## Environment
Node v26.12.1; npm 11.20.0; git 2.56.0.vfs.0.2; OpenCode v2.4.3; OS Windows (win32). Git repository initialised at `V:\cms-catalogue` with no commits yet. CLI model routes unavailable at step 0.5 check time: default route HTTP 530, local omniroute connection refused.
Resolved top-level packages (`npm ls --depth=0`): acorn@8.19.0, ajv@8.20.0, minisearch@7.2.0 (runtime), playwright@1.66.0, sharp@0.35.6. `ajv/dist/2020.js` import check passed. Playwright (`npx playwright --version` = 1.66.0) with Chromium: Chrome for Testing 160.0.8195.19 (playwright chromium v1259 + headless shell v1259) installed in `%LOCALAPPDATA%\ms-playwright` during step 0.7 with user-approved network download; launch and page-open verified.
