# Instructions.md — OpenCode Implementation Playbook

**Project:** CMS-First MVP (reusable static client-side catalogue module + two fictional demo sites)
**Companion document:** `Architecture.md` Revision 2.5 (the approved specification; this file is the build procedure)
**Document status:** Revision 2.5: Revision 2.4 plus the user's approved wording fix to `Architecture.md` 15.4 (Q2; step 1.8 test description aligned; no other change). Revision 2.4 was Revision 2.3 plus the incorporation of the user's three approved decisions (the AC-36 clarification, formerly PSC-1, now in `Architecture.md` Revision 2.4; the initial `cms/VERSION` value `1.0.0`; the development-dependency pins). Earlier corrections kept: Node.js minimum 20.9.0; `acorn@8.19.0`; commit sequencing in Phase 0; producer staging, validation and publication order in step 3.1; `cms/VERSION` in step 0.4a; exact dependency installation in step 0.3. Written against the approved `Architecture.md` Revision 2.4. Supersedes the first draft, which was written against an earlier architecture and is obsolete.
**Date:** 2026-12-13
**Implementation gate:** `Architecture.md` is approved. **Implementation starts only when the user has also explicitly approved this document (gate G0, section 9.4).**

---

## 0. How to read this document

1. `Architecture.md` is the single source of truth for *what* to build. This file says *in what order and how to verify*. Where the two disagree, `Architecture.md` wins and the discrepancy is reported, not silently resolved.
2. This file does not restate schemas, function signatures, error codes, regexes, rules or pseudocode. Every step names the `Architecture.md` section, decision (`AD-nn`), failure mode (`F-nn`), cross-file rule (`CR-nn`) or acceptance criterion (`AC-nn`) to implement. Copying them here would create two sources of truth. Where a step says "per 12.3.1" the agent reads that section; it does not work from memory of this file.
3. Tags: **[DOC]** = established by the OpenCode documentation read for this plan (https://opencode.ai/docs/ and the sub-pages listed in 1.1). **[CONV]** = a convention of this project, not an OpenCode feature. **[VERIFY]** = depends on something the documentation did not settle; the user or the agent checks it at the stated point.
4. Phases 0–8 are strictly ordered by the dependency table (section 10). A phase starts only when the previous phase's exit conditions are met and recorded.
5. This file contains no application code. Short command lines and file lists appear only where a step would otherwise be ambiguous.

### 0.1 What changed from the first draft (for the user's review)

Replaced because the architecture changed: no shards (single catalogue file, AD-15); no runtime schema validators or parity test (guards only, AD-05); MiniSearch is vendored as the one runtime dependency (AD-08, 15.4); ES2020 and baseline B1 (AD-29); one configuration file with six sections (AD-26/27); User Site at the domain root (AD-01); namespaced URL parameters with `cms-product` (AD-20); history rules without `history.back()` (AD-22, AD-58, AD-59); ranking is MiniSearch's score with a deterministic tie-break (AD-09, AD-44); publication snapshot consistency owned by the producer (AD-57); price as a number in major units (AD-31..33); acceptance criteria AC-01..AC-36 and tests named in 14.4. The tool names are those of `Architecture.md` section 3 (`gen-data`, `validate`, `build-cms`, `lint-source`, `vendor-lib`, ...).

### 0.2 Decisions approved by the user (recorded)

These were decisions for the user and have been approved. Approving them is **not** approval of this playbook: gate G0 (section 9.4) remains pending until the user explicitly approves this document.

- **AC-36 clarification (formerly PSC-1).** Approved wording, now in `Architecture.md` Revision 2.5 (introduced in 2.4): "The generator stages the complete candidate snapshot, including its manifest, validates the complete snapshot, and only then publishes it to the destination, writing the manifest last." Step 3.1 follows it, and nothing in this plan claims that GitHub Pages deploys files atomically or in order (6.3.1, 15.6).
- **Initial `cms/VERSION`:** `1.0.0` (step 0.4a).
- **Development dependency versions:** `ajv@8.20.0`, `sharp@0.35.6`, `playwright@1.66.0`, `acorn@8.19.0`, with `minisearch@7.2.0` as the runtime dependency and Node.js 20.9.0 or newer (step 0.3).

---

## 1. OpenCode capabilities this plan relies on, and what it does not

### 1.1 Documentation reviewed

Pages read: Overview, Config, Instructions, Agents, Permissions, Commands, Skills, Tools, Compaction, Snapshots, CLI. **Not read** (not needed, or not fetched): Models, Providers, MCP servers, Plugins, Policies, Warming, Network, Formatters, References, Attachments, Web search, Themes, Enterprise, Troubleshooting, Migrate from V1. The Overview page has a "V1" link and there is a "Migrate from V1" page, so the documentation describes a V2 and V1 exists. This was reviewed once; the plan does not depend on anything newer.

### 1.2 Features used (all **[DOC]**)

| Feature | What the docs establish | Used for |
|---|---|---|
| `AGENTS.md` | Read from the workspace and parents; combined, not overridden; conflicts are not resolved; nested files load when the agent reads a file or lists a directory in that area. `CLAUDE.md` is only a fallback when no `AGENTS.md` exists in that directory. No size limit is documented | Persistent project rules (section 3) |
| `instructions` config key | Array in `opencode.jsonc`; relative paths, globs, URLs; loaded after `AGENTS.md` files, in order | Pointing every session at the handoff file |
| Config files | `opencode.json` / `opencode.jsonc` in project root or `.opencode/`; merged with global config; schema at `https://opencode.ai/config.json` | Project configuration |
| Built-in agents | `build` (default, edits), `plan` (explores and plans, no edits to normal project files), subagents `general` and `explore` | Plan-then-build per phase |
| Custom commands | Markdown in `.opencode/commands/`; frontmatter `description`, `agent`, `model`, `subagent`; placeholders `$ARGUMENTS`, `$1`, `$2`; `` !`command` `` shell-output injection (runs **outside** the agent's permission flow) | Repeatable phase prompts |
| Permissions | Rules with `action`, `resource`, `effect` (`allow`/`ask`/`deny`); last matching rule wins; no match defaults to `ask`; `*` matches any characters including `/`; shell patterns ending in ` *` also match the bare command | Guardrails |
| Tools | `read`, `glob`, `grep`, `edit`, `write`, `patch` (some models only), `shell`, `webfetch`, `websearch`, `question`, `skill`, `subagent`. `edit` needs the old text to match exactly once unless `replaceAll` | Understanding tool behaviour |
| Compaction | Automatic summarisation near the context limit; keeps about 15,000 tokens of recent conversation by default; **lossy**; config `compaction.auto`, `compaction.keep.tokens`, `compaction.buffer`; instruction files are re-applied as baseline | Why handoff state must live in files (section 9) |
| Snapshots | `/undo` and `/redo`; filesystem restore **requires a Git repository**; untracked files over 2 MiB and git-ignored files are not captured; shell side effects are not reversed | Why Phase 0 creates a Git repo |
| CLI | `opencode [dir]` (TUI), `opencode run "<prompt>"` (non-interactive), `opencode debug paths` | Running sessions |

### 1.3 Not established by the documentation read (do not assume)

| Topic | Consequence in this plan |
|---|---|
| The model's context window size and which model the user will connect | Phases are small and every phase ends with a file-based handoff, so no phase depends on long context. The user chooses the model; this plan makes no model recommendation |
| How to switch agents (`plan` ↔ `build`) inside a running session | Never relied on. Planning prompts run through a command with `agent: plan` in its frontmatter (3.4), or in a separate session. Which works in the installed version is **[VERIFY]** in Phase 0 |
| Session resume / continue flags, `export`, `import`, an `init` command | The CLI page documents none. Every session starts from files |
| Whether `opencode run` can take a slash command | **[VERIFY]**. Commands are typed in the interactive interface as `/name args`. Non-interactive use is not assumed |
| Any "todo"/task-list tool | The Tools page lists none. Progress tracking is `docs/PROGRESS.md` **[CONV]** |
| Whether `.gitignore` is honoured by `glob`/`grep` | Page silent. `AGENTS.md` lists directories not to search; Phase 0 checks |
| Exact permission `action` names for every tool and the shell | Only some are shown. The config in 3.2 is minimal and is validated against the schema at `https://opencode.ai/config.json` **[VERIFY]** |
| V1 vs V2 config key names | The docs say V2 uses `permissions`, `shell`, `subagent` where V1 used `permission`, `bash`, `task`. The installed version is unknown. Phase 0 checks which keys the schema accepts **[VERIFY]** |
| Automatic Git commits | Not documented. Commits are made only when the user asks the agent to, or by the user **[CONV]** |
| Running a dev server in the background | Behaviour for long-lived servers is not detailed. Tests start and stop their own servers (`tests/helpers`), so no persistent server is needed |
| Plugins, MCP servers, Skills | Not used. Out of scope |

### 1.4 Honest limits of this plan

- No claim is made that a given model can complete a given phase in one session. Steps are small so that a failed or truncated session loses little and any session restarts from files.
- Compaction is lossy and automatic and may happen at any time. Decisions are therefore never kept only in conversation.
- The plan cannot make OpenCode ask for approval at phase boundaries. The human gates (9.4) are performed by the user, not by the tool.
- The build environment may be unable to reach the network, a real GitHub Pages site or a real mobile device. Those checks are **manual, performed by the user** (`docs/deploy-check.md`, `docs/device-checklist.md`), and the agent never reports them as passed.

---

## 2. Rules of engagement for every phase **[CONV]**

1. Follow `Architecture.md`. Never reopen settled `[C]` decisions or any `AD-nn` marked Approved. If the specification is ambiguous or contradictory, **stop the step**, write the question into `docs/PROGRESS.md` under *Open questions*, and continue only with work that does not depend on the answer.
2. **Exactly one runtime dependency: `minisearch` at the exact pinned version (AD-08, 15.4).** Allowed `devDependencies` are exactly those of 4.1: `ajv`, `sharp`, `playwright`, `acorn`. Adding any other package, or any version range, requires the user's approval first.
3. **Source constraints (4.3):** ES2020 syntax, native ES modules, no bundler, no transpiler, no minifier, none of the banned APIs, none of the banned CSS features. `npm run lint:source` and `npm run lint:css` (built in Phase 1) enforce them; run both after every code step.
4. **Only `core/search.js` may import MiniSearch**, and `cms/src/vendor/minisearch/minisearch.js` is never edited (2.4, 15.4).
5. **No real business or customer data.** Fictional brands and shops only.
6. **Scope A only.** Do not build a POS Worker, Sync API, CPC, Publisher, backend, database, authentication or framework. The future producer's responsibilities (6.3.1, 16) are implemented only as far as `tools/gen-data.mjs` and `tools/validate.mjs` need them.
7. **No code in `Architecture.md` terms is invented.** File names, directory names, module names and exports are exactly those of section 3 and 5. No extra top-level directories.
8. **The history rules are safety rules.** The CMS never calls `history.back()`, `forward()` or `go()`, writes nothing into `history.state`, and passes the current state unchanged to every `pushState`/`replaceState` (12.3.1, AD-58, AD-59). Do not "improve" this.
9. **No tuning of search ranking.** Boosts, options and the deterministic tie-break are as in 8.4–8.6. No custom re-scoring or field-priority sort.
10. One step at a time. After each step: run the step's tests, fix failures, update `docs/PROGRESS.md`, and stop at the step boundary if the step says so.
11. Never hide a failing test: no skipping, no weakening an assertion to pass. If a test is wrong, record why in `PROGRESS.md` and fix test and specification reference together.
12. Do not edit `Architecture.md` or `Instructions.md`. Discovered specification errors are reported; the user decides.
13. Report measured numbers honestly, including misses (14.5). Targets are not results.
14. Anything that needs a real GitHub Pages deployment, a real device, or the network is marked **manual** and left to the user. Never fabricate or assume its result.

---

## 3. OpenCode project setup (created in Phase 0)

### 3.1 `AGENTS.md` (project root) **[DOC]** mechanism, **[CONV]** content

Short, rules only. Include:

- One paragraph: what the project is, that `Architecture.md` is the specification and that `docs/PROGRESS.md` is the handoff file.
- The rules of section 2, compressed.
- The command list: `npm test`, `npm run test:unit`, `npm run test:integration`, `npm run test:browser`, `npm run lint:source`, `npm run lint:css`, `npm run build`, `npm run vendor`, `npm run vendor:lib`, `npm run serve -- <siteDir>`, `npm run validate -- <site>`.
- Exclusions: do not search or edit `node_modules/`, `build/`, `cms/dist/` or `sites/*/cms/` (generated copies), `cms/src/vendor/` (byte-identical vendored file), or generated `data/` and `img/` directories except through the tools that generate them.
- Reading rule: **do not load all of `Architecture.md`**; read only the sections a step cites, using the heading text to find them.
- Handoff rule: *at the start of a session read `docs/PROGRESS.md`; at the end of every step update it; at the end of a phase stop and wait for the user.*

The docs state that instruction files are combined without conflict resolution, so `AGENTS.md` must point to `Architecture.md` and never restate a rule differently.

### 3.2 `opencode.jsonc` (project root) **[DOC]** keys, **[VERIFY]** details

Intent, not final syntax. Validate against `https://opencode.ai/config.json` before relying on it.

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  // Always load the handoff file. Architecture.md is NOT preloaded (see below).
  "instructions": ["docs/PROGRESS.md"],
  "compaction": { "auto": true, "keep": { "tokens": 15000 } },
  "snapshots": true
  // permissions: see 3.3
}
```

`Architecture.md` is about 220 KB (roughly 55,000 tokens). Preloading it into every session would consume much of a typical context, and the docs give no limit. The default is therefore **on-demand reading of cited sections**. **[VERIFY]** in Phase 0: ask the user which model is connected and its usable window; if the window is at least about 3× the size of `Architecture.md`, adding `"Architecture.md"` to `instructions` is optional. No split into per-section files is made (that would create a second copy).

### 3.3 Permissions **[DOC]** concept, **[VERIFY]** exact names

Goals, expressed in the schema's actual rule syntax:

- Allow ordinary file reads and edits inside the project, and `node`, `npm`, `npx`, `git status|diff|log|add|commit`.
- Ask before: `git push`, `git reset`, `git clean`, `rm -r*`, any command touching paths outside the project, and installing any package not already in `package.json`.
- Deny: `sudo *` (the docs show a `policies` entry for this: action `tool.use`, resource `shell:sudo *`, effect `deny`); `curl`/`wget` to arbitrary hosts (the workspace network allowlist may block them anyway).
- Remember: last matching rule wins; no matching rule means `ask`; shell patterns ending in ` *` match the bare command too.

### 3.4 Custom commands **[DOC]** mechanism, **[CONV]** content

Create in `.opencode/commands/` (Markdown, body = prompt template):

| File | Frontmatter | Purpose |
|---|---|---|
| `phase-plan.md` → `/phase-plan 3` | `description`, `agent: plan` | Read `docs/PROGRESS.md`, this file's phase `$1`, and the cited `Architecture.md` sections; output a concrete step plan, files to touch, tests to add and risks; **edit nothing** |
| `phase-run.md` → `/phase-run 3.2` | `description` | Implement step `$1` only, run its tests and both lints, update `docs/PROGRESS.md`, stop |
| `phase-verify.md` → `/phase-verify 3` | `description`, `agent: plan` | Check every exit condition of phase `$1` read-only: run the listed commands, compare with the acceptance list, report pass/fail per item; edit nothing |
| `handoff.md` → `/handoff` | `description` | Rewrite *Current state* and *Next step* of `docs/PROGRESS.md` from the actual repository state |

Notes from the docs: `$1` is the first positional argument; missing arguments become empty; `` !`command` `` runs outside the permission flow, so use it **only for read-only commands** such as `` !`git status --short` ``. `@path` is not expanded in stored templates; say "read the file X" in the prompt text. Whether the `plan` agent may write `docs/PROGRESS.md` is **[VERIFY]**; `phase-plan` and `phase-verify` report in the conversation, and the user (or a following `/handoff`) writes the file.

---

## 4. Phase overview

| Phase | Title | Primary `Architecture.md` sections | Main output |
|---|---|---|---|
| 0 | Repository, tooling and OpenCode setup | 3, 4, 15.1, 15.4 | Wired repo, `AGENTS.md`, config, commands, `PROGRESS.md` |
| 1 | Contract, validator, lints and vendored MiniSearch | 6, 11.3, 4.3, 15.4, 14.8 | Schemas, fixtures, `tools/validate.mjs`, lints, vendored library |
| 2 | Core logic (DOM-free) | 5.4, 6.8–6.14, 7.5, 8, 9, 10, 12 | `cms/src/core/*` + unit tests |
| 3 | Data generation and dev server | 6, 10.7, 14.1, 14.8, 17.1 | `gen-data`, seed data, scenarios, large datasets, `serve.mjs` |
| 4 | Loader, application and UI | 5, 7, 11, 12, 13 | Working `mountCatalogue`, UI, styles, i18n |
| 5 | Demo sites, vendoring and CSS isolation | 11.8, 15.1–15.3, 15.6 | Two sites, vendored `cms/`, isolation and root-deployment tests |
| 6 | Browser suites, failure modes, accessibility | 12, 13, 14.4, 14.6 | Full browser suite; AC traceability |
| 7 | Performance and compatibility measurement | 14.2, 14.3, 14.5, 14.7 | `docs/perf-results.md` |
| 8 | Build, documentation and final acceptance | 15, 16, 14.6 | `cms/dist`, integration docs, third-site check, final checklist |

Steps are numbered `P.S` (for example `3.2`). A step is the unit of work for `/phase-run`.

---

## Phase 0 — Repository, tooling and OpenCode setup

**Objective:** a clean Git repository whose layout, scripts and OpenCode configuration match `Architecture.md` section 3, with nothing implemented yet.

**Prerequisites:** user approval (G0); **Node.js 20.9.0 or newer** (the architecture requires 20 or newer, AD-49; this plan is stricter because the pinned `sharp@0.35.6` requires 20.9.0 or newer); the user has connected a model in OpenCode (outside this plan).

**Steps**

- **0.1 Environment check.** `node --version` (must be 20.9.0 or newer), `git --version`; `opencode debug paths` **[DOC]**; record results in `docs/PROGRESS.md`. Stop and report if Node is older than 20.9.0.
- **0.2 Git repository.** `git init`; `.gitignore` per section 3.1 (`node_modules/`, `build/`, logs). Snapshots work only inside a Git repository **[DOC]**. **Commit control:** OpenCode never commits on its own initiative. It may prepare and verify files and leave them uncommitted (or staged with `git add`, which the permission rules allow); the first commit, and every later commit, is made by the user or only when the user explicitly asks or authorises OpenCode to make it, as the permission rules of 3.3 require.
- **0.3 `package.json` and dependencies.** `npm init -y`, then set `"private": true`, `"type": "module"` and an `engines` field of `{ "node": ">=20.9.0" }`. Add the scripts named in 3.1 (stubs allowed if each prints a clear "not implemented in this phase" message and exits 0; **every stub is listed in `PROGRESS.md` with the phase that replaces it**). Install with exactly these two commands, with exact versions and no ranges:

  ```
  npm install --save-exact minisearch@7.2.0
  npm install --save-dev --save-exact ajv@8.20.0 sharp@0.35.6 playwright@1.66.0 acorn@8.19.0
  ```

  `minisearch@7.2.0` is fixed by the architecture (4.1, AD-08, 15.4). The four development versions are **approved decisions of the user** (section 0.2; `Architecture.md` 4.1 and AD-49 name the packages only). Each was seen listed on 2026-12-13 in the registry metadata at `https://registry.npmjs.org/` (queried from the build sandbox with `npm view`, which returns the tarball URL and integrity hash for each version) and is compatible with Node 20.9.0 or newer (`sharp@0.35.6` declares `engines.node >=20.9.0`, which sets this plan's minimum; `playwright@1.66.0` declares `>=20`). `acorn` is pinned to **8.19.0** (registry-listed, published 2026-10-05). The agent never changes a pin; only the user may. The environment's route to the registry is a proxy, so the install itself is the final check: if `npm install` cannot resolve a pinned version, stop and report instead of choosing another. `package-lock.json` is generated by those install commands and records each package's integrity hash. **Ajv:** the schemas are JSON Schema 2020-12 (4.1, section 6), so `tools/validate.mjs` must use Ajv's 2020-12 build, `import Ajv2020 from "ajv/dist/2020.js"`, with strict mode on. The six schemas of `Architecture.md` compile under `ajv@8.20.0` in that configuration, and none uses the `format` keyword, so **`ajv-formats` is not needed and must not be installed**. Do not install any other package.
  Verify and record in `PROGRESS.md`: `package.json` `dependencies` equals `{ "minisearch": "7.2.0" }` and `devDependencies` contains exactly `ajv`, `sharp`, `playwright` and `acorn`, each with an exact version string (no `^`, `~`, `>`, `*`); `package-lock.json` exists, was generated by the install commands above and is **ready to commit** (it is committed only when the user commits it or explicitly authorises OpenCode to); `npm ls --depth=0` lists exactly those five; a one-line `node` check imports `ajv/dist/2020.js`.
- **0.4 Skeleton.** Create the directory tree of section 3.1 with `.gitkeep` files. No source files yet. Create `README.md` as a stub pointing to `Architecture.md`.
- **0.4a `cms/VERSION`.** Create `cms/VERSION` (a tracked source file listed in the tree of 3.1) containing one line: a semantic version `MAJOR.MINOR.PATCH` and nothing else. `Architecture.md` gives its purpose and format ("CMS semantic version", 3.1; `tools/build-cms.mjs` writes `cms/dist/VERSION`, 3.2 and 15.3; the version change is recorded on a MiniSearch update, 15.4). **The initial value is `1.0.0`**, approved by the user (section 0.2), so the file contains exactly `1.0.0`. After creation, `cms/VERSION` is changed only by the user; no step of this plan edits it. `tools/build-cms.mjs` (Phase 5.1) takes `cms/dist/VERSION` from `cms/VERSION` and never modifies the source file.
- **0.5 OpenCode configuration.** Write `AGENTS.md` (3.1), `opencode.jsonc` (3.2), permissions (3.3), commands (3.4). Check the schema at `https://opencode.ai/config.json` if the shell can reach it; otherwise ask the user to confirm the installed version's key names. Resolve the testable **[VERIFY]** items of 1.3: (a) does the `instructions` entry load (ask the agent to quote the first heading of `docs/PROGRESS.md`); (b) does `/phase-plan 0` run with the `plan` agent; (c) the context-window question of 3.2. Record outcomes under *OpenCode findings*.
- **0.6 Progress file.** Create `docs/PROGRESS.md` from the template in 9.2. Under *Decisions made during implementation* record the three user decisions of section 0.2 as already approved.
- **0.7 Browser binary.** `npx playwright --version`; check that a Chromium usable by Playwright exists. If not, `npx playwright install chromium` needs network access: ask the user; do not work around it **[VERIFY]**.

**Tests:** `node --version` reports 20.9.0 or newer; `npm install` succeeds; `npm ls --depth=0` shows exactly the five packages above.

**Acceptance:** Phase 0 acceptance does **not** assume that any commit happened; the lock file and the other Phase 0 files need only be present and verified, and `git status` is reported to the user, who commits. Repository tree equals section 3.1; `cms/VERSION` exists with the value the user chose; `dependencies` equals `{ "minisearch": "7.2.0" }` and the four development dependencies are exact-pinned; `/phase-plan 1` works; `docs/PROGRESS.md` exists and loads.

**Exit conditions:** acceptance checked; remaining **[VERIFY]** items listed to the user.

---

## Phase 1 — Contract, validator, lints and vendored MiniSearch

**Objective:** the contract is executable and every later phase is guarded mechanically.

**Files:** `schemas/*.v1.json`; `fixtures/contract/{valid,invalid}/*`; `docs/contract-v1.md`; `tools/validate.mjs`; `tools/lib/{canonical,crossfile}.mjs`; `tools/lint-source.mjs`; `tools/lint-css.mjs`; `tools/vendor-lib.mjs`; `cms/src/vendor/minisearch/*`; `tests/unit/*`, `tests/integration/*`.

**Steps**

- **1.1 Schemas.** Transcribe the six schemas (`common`, `manifest`, `taxonomy`, `catalog`, `stock`, `site-config`) **verbatim** from `Architecture.md` sections 6.2–6.6 into `schemas/`, using the `File:` markers. Do not improve them. Confirm each compiles as a 2020-12 schema with Ajv's 2020-12 build (`ajv/dist/2020.js`, strict mode; see step 0.3). Unknown-key policy and the single-file catalogue are as specified (AD-15).
- **1.2 Canonical JSON and hashing** (`tools/lib/canonical.mjs`, AD-40, 6.1). Tests: same input gives the same bytes and hash; key-order independence; a known-answer test whose expected SHA-256 the test computes independently with `node:crypto`; the 8-hex file-name convention.
- **1.3 Valid fixtures.** The valid examples of 6.2–6.6 plus the boundaries of 14.8 (maximum-length names, price 0.01 and 10000000, a 10,000-product file generated on demand rather than committed).
- **1.4 Invalid fixtures.** One defect per file as listed in 14.8 (missing required key, wrong type, bad pattern, extra key, bad enum, bad price, three-decimal price, bad id, bad timestamp, `qty` present, `//evil.com/` image base, config without `paths.data`).
- **1.5 `tools/validate.mjs` and `tools/lib/crossfile.mjs`** (6.11, 6.12): schemas for config, manifest, taxonomy, catalogue and stock; hash-in-file-name; **every cross-file rule CR-01..CR-13**, including the 10,000 limit (CR-05); image-file existence. Non-zero exit with file and rule id. This is the **L1 pre-publication validator** and the future Publisher reuses it, so it validates the **whole** snapshot (6.3.1): the manifest **and** every file the manifest references. It takes a site-root-shaped directory (a site name under `sites/`, or a path such as a staging directory containing `data/` and `img/`, plus `config/` when present), so the generator of step 3.1 can validate a candidate **before** it is published. Tests: **T-VALIDATE-*** (every valid fixture passes; every invalid fixture fails for its intended rule; each CR-rule has its own failing fixture; a 10,001-product file fails CR-05).
- **1.6 `tools/lint-source.mjs`** (4.3): `acorn` ES2020 module parse of `cms/src/**/*.js`; banned-API scan by identifier; parse-only check for `vendor/`. Self-test fixtures: one file per banned construct must fail. **T-COMPAT** (lint part).
- **1.7 `tools/lint-css.mjs`** (11.3): rules and self-tests, including `body {}`, `* {}`, `.cms-root .x {}`, a banned B1 feature, and the single allowed `html.cms-modal-open`.
- **1.8 `tools/vendor-lib.mjs` and the vendored library** (15.4, AD-08): copy `dist/es/index.js` and `LICENSE.txt` from `node_modules/minisearch` to `cms/src/vendor/minisearch/`, write `PROVENANCE.json`. Tests: **T-MINISEARCH**, **T-DEPS** (installed version equals pin; file byte-identical; SHA-256 equals provenance; licence present; ES2020 parse; no `import` or dynamic `import()`, no global or bare `fetch`, no `XMLHttpRequest`, no absolute-URL literal, checked on the syntax tree with the library's own `SearchableMap#fetch` Map method permitted (15.4); `dependencies` exact).
- **1.9 `docs/contract-v1.md`.** Human-readable summary that **links to** the schemas and to `Architecture.md` sections; no duplicated schema text.

**Tests:** `npm run test:unit`, `npm run test:integration`, `npm run lint:source`, `npm run lint:css`.

**Acceptance:** AC-27 (library part), AC-28, AC-26 (lint part); lints demonstrably fail on violations.

**Exit conditions:** green; stubs for this phase replaced; `PROGRESS.md` updated. **Gate G1.**

---

## Phase 2 — Core logic (DOM-free)

**Objective:** all non-UI behaviour implemented and unit-tested, with no browser objects and no dependency on `ui/*`.

**Files:** `cms/src/core/*` (module names, exports and responsibilities exactly as in 2.3 and 5.4), `tests/unit/*`.

**Steps**

- **2.1 `contract.js`** (a leaf): patterns, enums, limits, supported schema versions, error codes, defaults (AD-27). Test: every pattern equals the corresponding `pattern` in `schemas/*` where one exists.
- **2.2 `config.js`** (6.2, AD-26): mandatory keys `schemaVersion` and `paths.data`; optional keys take documented defaults; a mandatory failure is fatal and requests no dataset; theme-value sanitising; each module receives only its section (AD-27). **T-CONFIG-*** (every key valid, invalid and absent; no default can change a data or image location).
- **2.3 `guards.js`** (6.11): G-01..G-11 exactly; no schema engine, no repair, never throws. **T-GUARD-*** (each guard valid and invalid).
- **2.4 `format.js`** (6.14, AD-31..33): number in major units, never rounded, `Intl.NumberFormat`; invalid price makes a product ineligible. **T-PRICE**, **T-FORMAT-***.
- **2.5 `i18n.js`** (5.5): language-map resolver and fallbacks. **T-I18N-***.
- **2.6 `images.js`** (10.3–10.4, AD-36): `validateImagesBase`, `resolveImageUrl`. **T-IMG-*** including `//evil.com/`, `/../x/`, non-allow-listed https, uppercase hex, wrong width, query strings.
- **2.7 `freshness.js`** (section 9): injected clock; every row of 9.7; leap year, 30 February, offsets, no-offset string; exactly 36 h shows no banner, 36 h + 1 s shows it. **T-FRESH-***.
- **2.8 `dataset.js`** (6.8, 6.9): join, category resolution with `__other`, eligibility rule, first-wins on duplicate ids, orphan stock ignored, no quantity field, **deduplicate before indexing**. **T-DATASET-*** using the cases of 17.1 as unit data (E-01..E-26).
- **2.9 `search.js`** (section 8): normalisation, tokenizer, MiniSearch configuration of 8.4, query cap (8 tokens, 40 characters), empty-query bypass, chunked index build with yield (8.5), deterministic tie-break (score, then name collator, then id; AD-44). **T-NORM, T-TOKEN, T-SEARCH-*** against the **real vendored MiniSearch** with the golden behaviours of 8.6. Expected orders are recorded for the pinned version. **Assert only what 8.6 asserts: never an absolute name-before-brand-before-category ordering (AD-09).** **T-RANK** (score-descending, equal scores resolved by name then id, shuffled input gives identical output).
- **2.10 `query.js`** (8.7–8.8): search composed with category (AND), availability, sort; counts. **T-FILTER, T-SORT** (function level).
- **2.11 `state.js`** (section 12): byte-preserving parse and build of the five reserved parameters (`cms_q`, `cms_cat`, `cms_av`, `cms_sort`, `cms-product`), foreign parameters and fragment kept verbatim; `historyAction` returning decisions **as data**. It must **never** return a back, forward or go action and never a marker (12.3.1). **T-URL-*** (every row of 12.1–12.3), including **T-URL-HIST-1..4** at function level.
- **2.12 Architecture-rule tests (T-ARCH, 2.4):** no browser objects in `core/*` except as arguments; `core/*` imports nothing from `ui/*`; only `core/search.js` imports `vendor/`; no bare or URL imports; no module reads a configuration section it was not given; no `shard` token in `cms/src`, `schemas`, fixtures or documentation except the deferral notes.

**Tests:** after each step, its tests, then `npm run lint:source`.

**Acceptance:** AC-03, AC-04 (data part), AC-05 (function part), AC-06, AC-07 (function part), AC-08, AC-09, AC-11, AC-16 (config part), AC-17, AC-20 (function part), AC-22, AC-33.

**Exit conditions:** green unit suite and lint; an AC-to-test mapping so far is written into `PROGRESS.md`. **Gate: user confirmation.**

---

## Phase 3 — Data generation and dev server

**Objective:** deterministic fictional data (seed, performance sets, scenarios), images, and a dev server that behaves like root-level static hosting.

**Prerequisites:** Phase 1 complete (section 10). Steps 3.2–3.5 depend on the generator of 3.1.

**Files:** `tools/gen-data.mjs`, `tools/lib/{rng,images}.mjs`, `tools/serve.mjs`, `sites/*/{config,data,img}/`, `fixtures/scenarios/*`, `tests/helpers/*`.

**Steps**

- **3.1 Generator core** (14.1, AD-40, AD-57, 6.3.1): deterministic PRNG (own implementation, no dependency); taxonomy, catalogue and stock through the canonical-JSON helper; images by `sharp`. One generator run follows the producer workflow of 6.3.1 in exactly this order. These are separate operations, and "manifest last" applies only to operation 4:
  1. **Build the candidate snapshot in staging.** Generate taxonomy, catalogue, stock and images from one consistent state of the seed into a staging directory under `build/`, laid out like a site root (`data/`, `img/`, and a copy of the site's `config/`). Nothing is written to `sites/<name>/` yet.
  2. **Construct the manifest in staging.** Compute each data file's hash and hashed file name, the counts, `datasetVersion` (increased only if a data file changed) and `lastSyncAt` (6.3), and write `manifest.json` into the **staging** directory, so file names, hashes and references are correct by construction. The manifest therefore exists in staging when validation runs.
  3. **Validate the complete candidate.** Run `tools/validate.mjs` on the staging directory: schemas, hash-in-file-name, **CR-01..CR-13**, image-file existence, for the manifest and every file it references (obligation 2 of 6.3.1). The validator is not weakened or skipped for any file.
  4. **Make the validated snapshot available in the destination** (`sites/<name>/data/`, `img/`) only if step 3 passed: write the hashed data files and images first and **`manifest.json` last** (the staging-order rule of 6.3.1; on the local filesystem no atomicity is claimed). A manifest-only change (only `lastSyncAt`) writes only the manifest.
  5. **Failure leaves the previous publication intact.** If any of steps 1–3 fails, **nothing** is written to the destination: the previous manifest and every file it references stay byte-identical, and `lastSyncAt` and `datasetVersion` are unchanged. The generator never deletes a file the previous manifest references (the one-publish-cycle retention of obligation 5). Staged files are scratch under `build/`.
  **Approved wording.** These operations implement AC-36 as clarified in `Architecture.md` Revision 2.5 (introduced in 2.4; section 0.2), which is consistent with 6.3.1 layer 1: the staged snapshot includes the manifest and the validator covers it.
  This is producer-side consistency only. It makes no claim about when a visitor's browser or cache sees the files, and nothing in this plan assumes GitHub Pages deploys files atomically or in order (6.3.1, 15.6).
- **3.2 Seed datasets** (60 products plus the demo cases of 17.1) for `sunrise-kirana` (grocery) and `shree-stationery` (stationery); fictional names only; `config/site.config.json` per site. Scenario-only cases (E-08, E-12, E-13, E-19, E-25, E-26) are **not** in demo data (it must pass the validator).
- **3.3 Images** (10.7): square WebP placeholders at the allowed widths; ids per 10.1; some products without or with deliberately invalid image ids in scenarios only.
- **3.4 Performance sets:** `--count` for s500, s5000, s10000 with **realistic text** (14.1), and s10001 which the validator must reject (CR-05). Generated into `build/`, never committed.
- **3.5 Scenarios** (14.8): every scenario folder via `gen-data --scenario <name>`, generated from the valid seed so hashes stay consistent; deliberately invalid ones are labelled and are never validator inputs.
- **3.6 `tools/serve.mjs`** (15.5, 14.3): Node `http` and `zlib` only; a site root served **at `/`**; MIME types; gzip; cache headers resembling GitHub Pages (600 s; manifest revalidated); a test hook to alternate datasets for the `version-change` scenario; clean shutdown. Tested by starting and stopping it from a test.

**Tests:** **T-GEN-*** (byte-identical on a second run; the staged candidate, including its manifest, passes the validator before anything is written to the destination; a deliberately broken candidate (for example a wrong hash, a count mismatch or an orphan stock entry) fails validation and leaves the destination byte-identical, with the previous manifest and its files intact; on success the destination also passes `validate`; the manifest is written after the hashed files it references; previous-snapshot files are not deleted); `npm run validate -- sunrise-kirana` and `-- shree-stationery`; `serve.mjs` header tests.

**Acceptance:** both demo sites validate; every non-intentionally-invalid scenario validates; AC-36 (generator and validator part).

**Exit conditions:** green; data regenerated twice with identical output; `PROGRESS.md` updated.

---

## Phase 4 — Loader, application and UI

**Objective:** `mountCatalogue` works end to end against the seed data, honouring every contract in section 5.

**Files:** `cms/src/cms.js`, `cms/src/app.js`, `cms/src/core/loader.js`, `cms/src/ui/*`, `cms/src/styles/cms.css`, `cms/src/i18n/en.json`, `tests/integration/*`, a minimal mount page under `tests/browser/`.

**Steps**

- **4.1 `i18n/en.json`** with exactly the keys of 17.2. Test: the banner equals `Stock information may be out of date.`; no forbidden closure terms (AC-12).
- **4.2 `loader.js`** (section 7): fetch wrapper with timeout and retry rules of 7.2; **nine gated stages**; the three data files fetched **in parallel, all required**; any failure fatal on initial load with no partial catalogue (7.10); the single 404 re-sync of 7.6 (one manifest refetch, at most one restart, never mixing files of two manifests); manifest revalidated (`no-cache`). **T-LOAD-*, T-RESYNC** against `serve.mjs` and scenarios.
- **4.3 `app.js` and `cms.js`** (5.1–5.3, 5.10): `mountCatalogue(el, {configUrl?})` resolving to `{destroy, refresh, version}` and **never rejecting**; feature check (F-01); single-instance guard; strings URL from `import.meta.url` (no `cmsBase`); events and error codes exactly as 5.3; the snapshot `{manifest, taxonomy, dataset, index, freshness}` replaced atomically (7.7, AD-13). `refresh()` builds the **new index before the swap**; a failed refresh keeps the old snapshot; a manifest-only update shares dataset and index and changes only the timestamp and banner (AC-13, AC-14, AC-15). **T-REFRESH-***.
- **4.4 UI** (5.6–5.9): controls, cards, result count live region, freshness block and banner, update bar, notices, error panels, Show more. DOM built with `createElement`, `textContent` and `setAttribute` only (no `innerHTML` family).
- **4.5 Dialog** (5.9, 12.8): native `<dialog>` with fallback; focus management; scroll lock through `html.cms-modal-open`; accessibility baseline (AD-56).
- **4.6 URL and history wiring** (section 12, 12.3.1, AD-22, AD-58, AD-59): reads at mount; `replaceState` for typing, normalisation and **every control close**; `pushState` for category, availability, sort and dialog open; every call passes `history.state` unchanged; `popstate` derives state from the URL only; **no `history.back()/forward()/go()` anywhere, no patching or polling of the History API**; `destroy()` per 5.2 and 12.7. **T-URL-HIST-5** (a rejected history call is caught).
- **4.7 `styles/cms.css`** (section 11): variables, defensive baseline, naming; `npm run lint:css` passes.
- **4.8 Mount smoke test:** a minimal page under `tests/browser/` that mounts against the seed data; Playwright test: cards render, no console errors, `destroy()` cleans up. **T-MOUNT.**

**Tests:** `lint:source`, `lint:css`, unit, integration; Playwright smoke.

**Acceptance:** AC-01 (one page), AC-02, AC-13, AC-14, AC-15, AC-16, AC-18, AC-25 (loader-level cases), AC-12.

**Exit conditions:** green; known gaps listed in `PROGRESS.md`. **Gate G4: the user views the first working catalogue.**

---
## Phase 5 — Demo sites, vendoring and CSS isolation

**Objective:** two complete fictional sites that vendor the CMS, run from the domain root, and prove isolation.

**Files:** `sites/sunrise-kirana/*`, `sites/shree-stationery/*` (`index.html`, `assets/site.css`, `.nojekyll`, `config/`, vendored `cms/`, generated `data/` and `img/`), `tools/{build-cms,vendor,check-vendor}.mjs`, `tests/browser/isolation*`.

**Steps**

- **5.1 `tools/build-cms.mjs`, `tools/vendor.mjs`, `tools/check-vendor.mjs`** (15.3, AD-50): run both lints, copy `cms/src/**` (including `vendor/minisearch/`) to `cms/dist/` unchanged, write `cms/dist/VERSION` (from `cms/VERSION`, which is never modified by the build) and `cms/dist/FILES.sha256`; vendor into `sites/<site>/cms/`; `check-vendor` fails on a single differing byte. **T-VENDOR.** No minification, transpiling or concatenation.
- **5.2 `sunrise-kirana`:** clean conventional host CSS, header, navigation, footer, light-green theme; the container with fallback content, the stylesheet link and the module script exactly as the integration contract of 5.1; root-relative paths only (AD-02).
- **5.3 `shree-stationery`:** visually distinct, with the deliberately aggressive host CSS of 11.8 written as ordinary rules (no `!important`) and its own `history.state` properties used by the history browser tests later.
- **5.4 Isolation tests T-ISO-1..5** exactly as defined in 11.8, run on both sites (AC-23).
- **5.5 Fixing isolation failures:** adjust `cms.css`, never the host CSS. If a failure cannot be fixed with a scoped rule, **stop and report**: this is the Shadow-DOM decision threshold of 11.7 and is the user's call.
- **5.6 `T-DEPLOY-ROOT`** (15.6): each demo site served at `/` on two distinct origins (`localhost` and `127.0.0.1`); the smoke suite runs on both; the network log shows every CMS request is same-origin, root-relative, with no site-folder prefix and no other origin.

**Acceptance:** AC-01 (both sites), AC-23, AC-24 (mount/destroy part), AC-29 (automated part), AC-27 (distribution part); `check-vendor` passes.

**Exit conditions:** green; screenshots of both sites at 360 px and 1280 px in `build/` (not committed) for the user's visual review (Playwright `deviceScaleFactor` 2). **Gate G5.**

---

## Phase 6 — Browser suites, failure modes and accessibility

**Objective:** every acceptance criterion that can be tested here, and every triggerable failure-mode row, has a passing test.

**Steps**

- **6.1 Behaviour:** **T-SEARCH-UI** (typing, no network request per keystroke, results follow the order of the unit-tested search function), **T-FILTER / T-SORT**, Show more, empty and zero-result states with the `Search all categories` hint, **T-IMAGE-FALLBACK** (AC-05, AC-07, AC-08, AC-21).
- **6.2 Dialog:** **T-DIALOG**: open, close by button, `Esc` and backdrop, focus placement and return, scroll lock, the fallback path with `showModal` removed (5.9, 12.8).
- **6.3 URL and history:** **T-URL-BROWSER**, **T-URL-HOSTPUSH-1..3** exactly as named in 14.4: a host page with `#contact`, `?utm=a%20b` and its own `history.state` properties including ones named `cmsDialog` and `__cmsCatalogueV1`; open, close by each control, Back, Forward, Back-then-Forward reopening, direct link, reload with a dialog open, invalid and ineligible ids, `destroy()`; the host pushing `history.pushState(history.state, ...)` with and without `cms-product` while a dialog is open; `destroy()` before and after a host push. Assertions: a close never changes `history.length` or position, the host's entry and state are never altered or undone, no wrapper or polling is installed on the History API (AC-10, AC-24, AC-35).
- **6.4 Freshness:** **T-FRESH-UI** with Playwright's clock control for every row of 9.7 and the scenarios `fresh`, `stale`, `exactly-36h`, `36h-plus-1min`, `timestamp-*`, `manifest-only-update` (AC-11, AC-14).
- **6.5 Failure modes:** one test per triggerable row F-01..F-33 and per scenario of 14.8; assert the user-visible panel or notice and that **no exception escapes `mountCatalogue`**. Rows that cannot be triggered in Chromium (below-baseline browsers) are covered by the stubbed feature-check unit test and the manual device checklist and are listed as such (AC-02, AC-18, AC-25, AC-26). **T-LOAD-UI.**
- **6.6 Refresh and version change:** update bar, atomic swap, state preservation, failed refresh keeps the old snapshot, a new manifest seen before one of its files recovers through the 7.6 restart or fails safely keeping the previous snapshot (AC-13, AC-15, AC-36).
- **6.7 Accessibility:** **T-A11Y**: keyboard-only run, focus order, dialog focus trap and return, `aria` attributes, contrast of both themes through `tools/lib/contrast.mjs` (AC-30).
- **6.8 Limits:** **T-LIMIT-10000** (the s10000 dataset loads, searches and renders) and **T-IMGDIR** (10,000 distinct images in the flat directory) (AC-19).
- **6.9 Traceability:** `docs/ac-traceability.md` mapping AC-01..AC-36 to test files. An AC without a passing test is listed as a gap with the reason (manual, or not testable here).

**Acceptance:** every AC except AC-26 (manual part), AC-29 (manual part), AC-31 (Phase 7) and AC-34 (Phase 7) has a passing test or a recorded gap.

**Exit conditions:** full `npm test` green; traceability complete.

---

## Phase 7 — Performance and compatibility measurement

**Objective:** measure against the targets of 14.2 and report honestly. Targets are **targets**: a miss is a finding, not something to hide, and **no fallback (D-16) is implemented without the user's approval** (14.5).

**Steps**

- **7.1 Marks:** confirm the `performance.mark` names of 14.3 exist and nothing else was added.
- **7.2 T-PERF-SIZE, T-PERF-PARSE, T-PERF-INDEX (longest task ≤ 100 ms), T-PERF-RENDER, T-PERF-E2E, T-PERF-CLS, T-PERF-DOM, T-PERF-PAYLOAD** per 14.7, Chromium with CDP network and CPU throttling, profiles P4 and P6, **5 runs per case, median and p90**, datasets s500, s5000 and s10000.
- **7.3 T-PERF-SEARCH and T-PERF-FILTER:** the in-page benchmark of 14.3 (20 queries, 12 changes, 5 runs).
- **7.4 `docs/perf-results.md`** (14.3): machine, Node and Chromium versions, settings, raw runs, medians, p90, verdict against each target, **and what was not measured**. The architect's probe figures in 6.15 are not results.
- **7.5 Manual items left to the user:** the real low-end Android run (`docs/device-checklist.md`) and the GitHub Pages checks (`docs/deploy-check.md`). The agent writes the checklists (Phase 8) and records them as **pending**.

**Acceptance:** AC-31, AC-34 (reported against the budget), AC-26 (automated part). Misses are reported with the 14.5 options, not applied.

**Exit conditions:** results file complete; the user is told every miss. **Gate G7.**

---

## Phase 8 — Build, documentation and final acceptance

**Objective:** a releasable `cms/dist`, integration documentation, and a verified third-site procedure.

**Steps**

- **8.1 Final build:** `npm run build` produces `cms/dist` with `VERSION` and `FILES.sha256`; re-vendor both sites; `check-vendor` green; both sites pass the browser suite on the vendored copy.
- **8.2 Documentation:** `docs/integration.md` (15.3: the six integration steps, the five reserved parameter names, the `destroy()`-before-route-change contract of 12.3.1 and AD-59, no reserved `history.state` key); `docs/deploy-check.md` (15.6 including the **publication visibility checks** (a)–(c), left for the user); `docs/device-checklist.md` (14.4); `README.md` (what this is, commands, scope, link to `Architecture.md`).
- **8.3 Third-site check (AC-32):** in a scratch copy, add a third site following 15.5 **without editing `cms/src`**; run `validate` and the parameterised smoke test over `sites/*`; delete the scratch copy; record any missing step in `docs/integration.md`.
- **8.4 Drift check:** `validate` on all sites and scenarios, the lints, **T-ARCH**, **T-DEPS**, **T-MINISEARCH**, **T-VENDOR**, the string scan for closure language (AC-12).
- **8.5 Final acceptance run:** execute the checklist of section 11 and write the result table into `PROGRESS.md`. Unticked manual items are listed for the user, never ticked by the agent.

**Exit conditions:** section 11 fully ticked, or each unticked item has a documented reason accepted by the user. **Gate G8.**

---

## 5. Prompts to use with OpenCode **[CONV]**

The commands of 3.4 are preferred. If the user types prompts, use this pattern for step `P.S`:

```
Read docs/PROGRESS.md, then Instructions.md "Phase P" step P.S, then only the
Architecture.md sections that step cites. Implement step P.S only. Follow AGENTS.md.
When done: run the step's tests, `npm run lint:source` and `npm run lint:css`;
update docs/PROGRESS.md; stop. If anything in the specification is ambiguous or
contradictory, stop and ask. Do not edit Architecture.md or Instructions.md.
```

Planning variant (read-only): the same, but "Do not edit files. Output a step plan, files to touch, tests to add, and risks."

---

## 6. Testing rules common to all phases

- Run the narrowest test first, then the relevant suite, then both lints.
- Unit tests use `node:test` and no network. Integration tests use `tools/serve.mjs` started and stopped by the test. Browser tests use Playwright and start their own server.
- Tests assert behaviour of the specification, with names as in 14.4. A golden search order is recorded for the pinned MiniSearch version and is never "fixed" by changing the library configuration (Phase 2, step 2.9).
- Any bug found gets a regression test before the fix.
- Failure output goes into `PROGRESS.md` only as a short summary, never as pasted logs.
- Generated large datasets live in `build/` and are never committed.

---

## 7. Phase-completion record (what each exit means)

A phase exits only when: (1) every acceptance item is met by a named passing test or a recorded manual check; (2) the full test suite passes; (3) `lint:source` and `lint:css` pass; (4) `docs/PROGRESS.md` marks the phase complete with date, test counts and open items; (5) `git status` shows only intended changes. The **user** confirms the exit before the next phase starts (9.4).

---

## 8. Error recovery

| Situation | Action |
|---|---|
| A step's tests fail and the cause is unclear after two fix attempts | Stop. Record in `PROGRESS.md`: symptom, what was tried, suspected cause. Do not continue to the next step |
| Specification is contradictory or incomplete | Stop that step; record under *Open questions*; do not guess for contract-affecting items |
| The session was compacted or restarted | Re-read `docs/PROGRESS.md` and the files named in *Next step*. Do not trust a conversation summary for decisions; decisions live in files **[DOC]** (compaction is lossy) |
| A change went wrong | `/undo` can restore files **inside the Git repository** **[DOC]**; shell side effects are not reversed; commit working states so Git is the real safety net |
| A tool call is denied by permissions | Do not work around it; report which permission blocked what |
| A dependency is missing or a package is wanted | Do not install anything outside rule 2 of section 2; ask |
| Network blocked | Do not retry by another route; ask the user to supply the file or run the command |
| A golden search order differs after an environment change | Do not edit the expectation; report it, because the pinned version or the normaliser changed |

---

## 9. Progress and handoff protocol

### 9.1 Principle

Conversation context is disposable. Everything that matters lives in the repository. `docs/PROGRESS.md` is the single handoff document.

### 9.2 `docs/PROGRESS.md` template

```
# Progress

## Current state
Phase: P   Step: P.S   Status: (not started | in progress | blocked | done)
Last updated: <date>   By: <session note>
Summary: <3–5 lines of what exists and works now>

## Next step
<exact step id and what to do first, files to open>

## Phase log
| Phase | Status | Date | Tests (unit/int/browser) | Notes |

## AC coverage so far
<AC id -> test names; gaps with reason>

## Decisions made during implementation
<only decisions inside the freedom Architecture.md leaves; each with reason>

## Open questions (for the user)
<id, question, blocking? which step>

## OpenCode findings
<results of the [VERIFY] items; what actually worked>

## Stubs and known gaps
<script or feature still stubbed, the phase that replaces it>

## Manual items pending (user)
<deploy-check, device-checklist, publication visibility checks>

## Environment
Node, npm, OS, resolved package versions, Chromium version
```

### 9.3 Update rules

Updated at the end of every step and whenever blocked. Short and factual. No logs, no code. Never deleted, only appended or revised.

### 9.4 Human approval gates **[CONV]**

The user reviews and says "go" at: (G0) approval of this document, before Phase 0; (G1) end of Phase 1; (G4) end of Phase 4, first working catalogue; (G5) end of Phase 5, isolation results and screenshots; (G7) end of Phase 7, performance results and any proposed fallbacks; (G8) final acceptance. Other phases proceed after the agent's own exit check and the user's quick confirmation. OpenCode cannot enforce gates; the instruction to *stop at the end of a phase and wait* is in `AGENTS.md`.

### 9.5 Starting a new session

1. Open OpenCode in the repository (`opencode` in the project directory **[DOC]**).
2. Confirm the handoff file loaded (ask the agent to state the current step from `PROGRESS.md`).
3. Run `/phase-plan` to plan or `/phase-run P.S` for the next step.

---

## 10. Dependencies between phases

| Phase | Needs | Why |
|---|---|---|
| 0 | G0 | No work before approval |
| 1 | 0 | Repository, package scripts |
| 2 | 1 | Schemas, vendored MiniSearch, lints guard new source |
| 3 | 1 | Schemas, canonical helper and validator; 2 is not required but useful for cross-checking |
| 4 | 2 and 3 | Core logic and data to run against |
| 5 | 4 | A working mount |
| 6 | 4 and 5 | Sites and scenarios |
| 7 | 6 | Measure only behaviour-complete code |
| 8 | 5, 6, 7 | Final build and acceptance |

Phases 2 and 3 may run in either order after Phase 1, never in parallel in separate sessions on the same working tree (the docs define no merge protocol).

---

## 11. Final acceptance checklist

- [ ] `npm test` green (unit, integration, browser) on a clean checkout after `npm install`; `npm run lint:source` and `npm run lint:css` green.
- [ ] `dependencies` equals exactly `{ "minisearch": "7.2.0" }`; `devDependencies` are the approved four; vendored MiniSearch byte-identical with provenance and licence (AC-27).
- [ ] Every valid fixture passes the validator and every invalid fixture fails for its intended rule; each CR-01..CR-13 has a failing fixture; s10001 is rejected (AC-19, AC-28).
- [ ] Demo sites mount without console errors; only eligible products appear; no quantity anywhere (AC-01, AC-03, AC-04); mounting never rejects (AC-02).
- [ ] Search runs over in-memory records through MiniSearch with the golden behaviours and deterministic ordering, with no absolute field-ordering claim (AC-05, AC-06, AC-09); filters, sort and availability chips behave per 8.7 (AC-07, AC-08).
- [ ] URL and history: five reserved parameters only; host fragment and foreign parameters preserved; no `history.back()/forward()/go()`; host state passed unchanged; host pushes never undone (AC-10, AC-35).
- [ ] Banner text exactly `Stock information may be out of date.`; 36 h boundary tests; no closure language (AC-11, AC-12).
- [ ] Atomic refresh and manifest-only update behaviours (AC-13, AC-14, AC-15); configuration rules (AC-16); no shard or partial-result mechanism (AC-17); fatal initial-load failures (AC-18).
- [ ] Image safety and fallback (AC-20, AC-21); price formatting without rounding (AC-22).
- [ ] CSS lint and T-ISO-1..5 on both sites (AC-23); `destroy()` leaves nothing (AC-24); every triggerable failure mode has a test (AC-25).
- [ ] ES2020 and banned-API lint, stubbed feature-check test (AC-26); keyboard and contrast tests (AC-30); third-site procedure without editing `cms/src` (AC-32); module configuration isolation (AC-33).
- [ ] Publication snapshot consistency in the generator and validator; no cross-file validation in the CMS beyond guards; no text assumes GitHub Pages ordering or atomicity (AC-36).
- [ ] `cms/dist` built, both sites vendored and passing, `check-vendor` green; root deployment on two origins (AC-29 automated).
- [ ] `docs/perf-results.md` complete with misses reported (AC-31, AC-34); `docs/ac-traceability.md` shows a test or a reasoned gap for every AC.
- [ ] **Pending for the user (not tickable by the agent):** the GitHub Pages and custom-domain checks including the publication visibility checks (`docs/deploy-check.md`, AC-29); the real low-end Android run (`docs/device-checklist.md`, AC-26, 14.2).
- [ ] No code, data or fixture contains a real business, brand or personal detail; no Scope B component was built; `docs/PROGRESS.md` is final with open questions listed.

— End of Instructions.md —