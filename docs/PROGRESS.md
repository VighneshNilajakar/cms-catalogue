# Progress

## Current state
Phase: 1   Step: 1.9   Status: done — Phase 1 complete, gate G1 reached
Last updated: 2026-12-14   By: OpenCode session (DeepSeek V4.1 Flash Free)
Summary: Step 1.9 done. `docs/contract-v1.md` is a human-readable, navigational summary of the v1 contract: it links to the six schemas, the document paths, and Architecture.md sections 6.1–6.6, 6.10–6.15, 14.8 and 15.4 (plus AD-40/AD-08 references), and repeats no schema text. It covers the publication snapshot and 8-hex hashed names, the three validation layers (L1 whole-snapshot validator with CR-01..CR-13, L2 guards, L3 error handling), canonical serialisation/hashing, versioning policy, price/size rules, fixtures, and the vendored MiniSearch contract. All 45 relative links and Architecture anchors were verified against the repository with a temporary checker (deleted afterwards). No code changed; `npm test`: 53/53; `lint:source` OK (1 file); `lint:css` OK (0 files). Nothing committed. Phase 1 acceptance (AC-27 library part, AC-28, AC-26 lint part) is recorded below; all Phase-1 stubs are replaced.

## Next step
Phase 2 step 2.1 — `core/contract.js` (Architecture.md 5.4, AD-27) — only after the user releases gate G1. At the phase boundary we stop and wait for the user.

## Phase log
| Phase | Status | Date | Tests (unit/int/browser) | Notes |
|---|---|---|---|---|
| 0 | in progress | 2026-12-13 | n/a | Steps 0.1–0.7 all complete (including 0.4a `cms/VERSION` = `1.0.0`). Exit check 2026-12-13: all acceptance items PASS except live `/phase-plan 1` test (provider routes unreachable; manual TUI item). |
| 1 | complete (G1) | 2026-12-14 | unit 19/19, integration: validate 20/20, lint-source 5/5, lint-css 4/4, vendor-lib 5/5 (`npm test` 53/53) | Steps 1.1–1.9 done: schemas, hashing, fixtures, validator (T-VALIDATE-*), both lints (T-COMPAT lint part), vendored MiniSearch (T-MINISEARCH/T-DEPS), contract summary doc. Gate G1 reached; awaiting user. |

## AC coverage so far
- AC-26 (lint part): source lint (step 1.6) + CSS lint (step 1.7) self-tests (T-COMPAT lint part). Feature-check-with-stubbed-globals and manual-device parts pending later phases.
- AC-27 (library part): T-DEPS + T-MINISEARCH (step 1.8) — exact runtime dependency, byte-identical vendored file and licence, provenance/SHA-256 verify, ES2020 with no imports or network loading. Remaining: `cms/dist/FILES.sha256` coverage comes with the Phase 5 build; the "no network beyond the site origin" browser proof is a later-phase test.
- AC-28: T-VALIDATE-* (step 1.5) — every valid/invalid fixture and each CR rule covered.

## Decisions made during implementation
Already approved by the user (`Instructions.md` 0.2), recorded here per step 0.6. These are user decisions, not implementation decisions:

- **AC-36 clarification (formerly PSC-1).** Approved wording, now in `Architecture.md` Revision 2.4: "The generator stages the complete candidate snapshot, including its manifest, validates the complete snapshot, and only then publishes it to the destination, writing the manifest last." Step 3.1 follows it; nothing in the plan claims GitHub Pages deploys files atomically or in order (6.3.1, 15.6).
- **Initial `cms/VERSION`:** `1.0.0` (step 0.4a; created and verified — file contains exactly `1.0.0`, changed only by the user thereafter).
- **Development dependency versions:** `ajv@8.20.0`, `sharp@0.35.6`, `playwright@1.66.0`, `acorn@8.19.0`, with `minisearch@7.2.0` as the runtime dependency and Node.js 20.9.0 or newer (step 0.3).

Implementation decisions (inside the freedom Architecture.md leaves):

- **Vendored-library verification (step 1.8):** `PROVENANCE.json` uses the §15.4 field order, 2-space indent and a trailing newline; `sha256` is the bare lowercase hex digest of `minisearch.js` (same convention as `tools/lib/canonical.mjs`). `tools/vendor-lib.mjs` fails on a non-exact pin, an installed version different from the pin, or a missing lockfile integrity. T-MINISEARCH's network check is semantic over the Acorn AST (no `ImportDeclaration`, no dynamic `import()`, no bare `fetch`, no `window/globalThis/self/global.fetch`, no `XMLHttpRequest`, no absolute-URL string literal) because the byte-identical MiniSearch 7.2.0 file contains `SearchableMap#fetch`, a Map lookup method; a literal `fetch(` substring scan would contradict byte-identity (see Q2).
- **CSS lint flex-gap detection (step 1.7):** a `gap` declaration is flagged only when the same rule declares `display: flex|inline-flex` (grid `gap` stays allowed, per §4.3's "use grid with gap"); the selector check follows §11.3's regex literally against each selector in the list. Unknown block at-rules are skipped without selector checks; `@media`/`@supports` are descended.
- **Source-lint target and vendor handling (step 1.6):** `tools/lint-source.mjs` takes an optional file/directory argument (default `cms/src`) so self-test fixtures can be linted individually. Any path containing a `vendor/` segment is parse-only for the banned-API scan but must contain no `import` declarations (§4.3 vendor rule; network-call checks for the vendored file are covered by T-MINISEARCH in step 1.8). Post-ES2020 constructs are caught both by Acorn's `ecmaVersion: 2020` parse and by explicit AST checks (top-level await, logical assignment, private identifiers, class fields, numeric separators, regex `d` flag).
- **Validator CLI contract (step 1.5):** `node tools/validate.mjs <siteRoot>`; exit 1 on any error, 0 when only warnings (CR-08/CR-12 are warnings per §6.12 severities), 2 on usage/IO errors. `config/` is validated when present and optional when absent; manifest-referenced files are resolved by basename inside `data/` only. Cross-file checks run on parsed documents even when a schema check also fails, so CR-05 is reported at 10,001 products alongside the schema `maxItems` error. `tools/lib/crossfile.mjs` is pure (docs + file-bytes map + image-existence callback) so the future Publisher/generator reuses it unchanged.
- **Canonical key order (step 1.2):** `tools/lib/canonical.mjs` sorts object keys recursively in code-unit order. Reason: step 1.2 requires key-order independence, while §6.1's "order of the examples" is semantic (schema property order is not alphabetical, e.g. product `id,name,brand,desc,...`) and undefined for arbitrary values. The §6.1 collection rules still hold: `stock.items` keys sort ascending via the recursive sort, and `catalog.products` are ordered by the explicit `sortProductsById` helper (byte order, input not mutated). All in-repo producers/consumers share this module, so CR-01 filename hashes verify against the exact file bytes. The manifest exception (2-space indent + trailing newline) is kept, with the same sorted keys for determinism.

## Open questions (for the user)
- Q1 (non-blocking, step 0.5 VERIFY (c)): Which model is connected in OpenCode and what is its usable context window? If the window is at least ~3× `Architecture.md` (~55k tokens, i.e. ~165k+), adding `"Architecture.md"` to `instructions` in `opencode.jsonc` is optional. Default retained meanwhile: Architecture.md is NOT preloaded; cited sections are read on demand.
- Q2 (non-blocking, step 1.8, specification wording): §15.4's verification list says the vendored file "contains no ... `fetch(`", but the pinned MiniSearch 7.2.0 `dist/es/index.js` that must be copied byte-identically defines and calls `SearchableMap#fetch` (a Map lookup, not the network API), so the literal substring necessarily appears. T-MINISEARCH enforces the evident intent on the AST (no global/bare `fetch`, no `XMLHttpRequest`, no imports, no URL literals). If you want the wording amended, that is an Architecture.md edit only you can make; no implementation change is needed.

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
Real scripts now: `validate` (step 1.5), `vendor:lib` (step 1.8), `test` / `test:unit` / `test:integration` (wired in step 1.5; `npm test` = unit + integration, 53/53). Remaining stubs print "not implemented in this phase" and exit 0:
- (`lint:source`/`lint:css` replaced in steps 1.6/1.7; `lint:source` now lints the vendored `minisearch.js` as parse-only, 1 file; `lint:css` still lints 0 files)
- `serve` → replaced in Phase 3
- `build`, `vendor` → replaced in Phase 5
- `test:browser` → basic form replaced in Phase 5; full browser suite in Phase 6

## Manual items pending (user)
- Release gate G1 before Phase 2 begins (Phase 1 is complete; step 2.1 is queued).
- Make the first Git commit (and every later commit) when ready; the agent does not commit unless explicitly asked or authorised.
- In the OpenCode TUI, run `/phase-plan 0` and confirm it runs with the `plan` agent and edits nothing (VERIFY (b); CLI model routes were unreachable during step 0.5).
- Answer Q1 (connected model and usable context window) when convenient.

## Environment
Node v26.12.1; npm 11.20.0; git 2.56.0.vfs.0.2; OpenCode v2.4.3; OS Windows (win32). Git repository initialised at `V:\cms-catalogue` with no commits yet. CLI model routes unavailable at step 0.5 check time: default route HTTP 530, local omniroute connection refused.
Resolved top-level packages (`npm ls --depth=0`): acorn@8.19.0, ajv@8.20.0, minisearch@7.2.0 (runtime), playwright@1.66.0, sharp@0.35.6. `ajv/dist/2020.js` import check passed. Playwright (`npx playwright --version` = 1.66.0) with Chromium: Chrome for Testing 160.0.8195.19 (playwright chromium v1259 + headless shell v1259) installed in `%LOCALAPPDATA%\ms-playwright` during step 0.7 with user-approved network download; launch and page-open verified.
