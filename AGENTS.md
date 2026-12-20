# Project instructions

This project is the CMS-First MVP: a reusable static client-side catalogue module plus two fictional demo sites. `Architecture.md` is the specification and single source of truth for what to build (where it and `Instructions.md` disagree, `Architecture.md` wins and the discrepancy is reported, not silently resolved). `docs/PROGRESS.md` is the handoff file that carries state between sessions.

## Automation override (approved by the user on 2026-12-18)

The user only runs commands and does not read intermediate output. An architect reviews the pushed repository at the end of each phase. Where `Instructions.md` says OpenCode does not commit, or that the user confirms a gate, this section applies instead. `Architecture.md` is not affected.

- **Commits happen only through `node tools/commit-step.mjs`.** Never run `git commit`, `git push`, `git tag`, `git reset`, `git clean`, `git rebase`, or any force option yourself, and never find another way to do it. The tool runs `npm test`, `npm run lint:source` and `npm run lint:css`, refuses a red tree, refuses forbidden paths and dependency changes, commits everything, and pushes.
  - Finished step: update `docs/PROGRESS.md` first, then `node tools/commit-step.mjs commit <id> "<short title>" "<body>"`. The body lists assumptions, deviations and open questions, or `none`.
  - Blocked step: `node tools/commit-step.mjs blocked <id> "<reason>" "<details>"`. This is a checkpoint for the architect and is not gated.
  - A refusal from the tool (exit code 2 or 3) means the step is not finished. Fix the cause. Never weaken a test, a lint, a guard or the tool to get past it.
- **Gates.** The user-confirmation gates of `Instructions.md` are replaced by `/phase-verify <n>` (writes `docs/VERIFY-<n>.md`, tags `phase-<n>-ready`) plus the architect's review of the pushed repository. Always stop at the end of a phase; never start the next phase on your own. Gates G4, G5, G7 and G8 (a person looks at the product or results) are unchanged: never record them as passed.
- **Ambiguity or a gap in the specification.** Do not ask the user; nobody is watching. If the choice does not change a contract file shape, a dependency, a security property or a public API, take the most conservative reading, record it as `ASSUMPTION A-nn: <what, why, section id>` in `docs/PROGRESS.md` and in the commit body, and continue. Otherwise stop the step as BLOCKED.
- **Stop the step as BLOCKED** (checkpoint with the `blocked` command, then end your reply) when: a test or lint still fails after two fix attempts on the same failure; the step needs a change to `Architecture.md`, a schema or a contract file shape; it needs a new dependency; it needs the network, a real device or a real deployment; the specification contradicts itself; or the work would leave the scope of the step. Do not guess your way past these.
- **Protected files.** Do not change `Architecture.md`, `Instructions.md`, `AGENTS.md`, `opencode.jsonc`, `tools/commit-step.mjs` or `.opencode/commands/*` unless the user's current request says to. The tool refuses to commit the first two.
- **Every step's record** in `docs/PROGRESS.md` states: files changed, test count, assumptions, deviations from `Architecture.md` (section ids), open questions, next step. Report measured numbers as measured.

## Rules

- Follow `Architecture.md`; never reopen settled decisions. If it is ambiguous or contradictory, apply the Automation override above.
- Exactly one runtime dependency: `minisearch` at the exact pinned version. Allowed devDependencies are exactly `ajv`, `sharp`, `playwright`, `acorn` (exact versions). Adding any other package or any version range requires the user's approval first (the commit tool enforces this).
- Source constraints: ES2020 syntax, native ES modules, no bundler, transpiler or minifier, none of the banned APIs or CSS features (`Architecture.md` 4.3). Run `npm run lint:source` and `npm run lint:css` after every code step.
- Only `core/search.js` may import MiniSearch; `cms/src/vendor/minisearch/minisearch.js` is never edited.
- No real business or customer data; fictional brands and shops only.
- Scope A only: no POS Worker, Sync API, CPC, Publisher, backend, database, authentication or framework.
- Invent no names: file names, directories, modules and exports are exactly those of `Architecture.md` sections 3 and 5. No extra top-level directories. (`tools/commit-step.mjs` and `.opencode/` are workflow tooling, not part of the product, and are never shipped.)
- History rules are safety rules: never call `history.back()`, `forward()` or `go()`, write nothing into `history.state`, and pass the current state unchanged to every `pushState`/`replaceState`.
- No tuning of search ranking: boosts, options and the deterministic tie-break are as specified; no custom re-scoring.
- One step at a time: after each step run its tests, fix failures, update `docs/PROGRESS.md`, commit through the tool, and stop at the step boundary.
- Never hide a failing test: no skipping, no weakening an assertion to pass.
- Report measured numbers honestly, including misses. Targets are not results.
- Whenever anything under `cms/src/` changes, run `npm run build` and then `npm run vendor` before committing, so `cms/dist/` and both sites' `cms/` copies match the source. The commit gate runs `node tools/check-vendor.mjs` and refuses the commit otherwise.
- Generated image bytes depend on the platform's SVG text renderer and fonts. Tests compare image format, size and ids, never image bytes against committed files or another machine. Ids and hashes of data files never depend on image bytes.
- Browser tests need Chromium, which the user installs (`npx playwright install chromium`). If Chromium is missing, record the browser-dependent checks as MANUAL and finish every step that does not need it; do not block the whole phase for it.
- Performance tests (Phase 7) measure and report; they never fail on a missed budget, because a miss is a finding for the user (Instructions Phase 7). Run them through their own script (`npm run test:perf`), keep them out of `npm test` and out of the commit gate, write raw runs, medians, p90 and the machine, Node and Chromium versions to `docs/perf-results.md`, and never claim a target was met without the measured number. Implement no fallback (D-16) without the user's approval.
- Anything needing a real GitHub Pages deployment, a real device, or the network is **manual** and left to the user; never fabricate its result. List it under "Manual" in `docs/VERIFY-<n>.md`.

## Commands

- `npm test`
- `npm run test:unit`
- `npm run test:integration`
- `npm run test:browser`
- `npm run lint:source`
- `npm run lint:css`
- `npm run build`
- `npm run vendor`
- `npm run vendor:lib`
- `npm run serve -- <siteDir>`
- `npm run validate -- sites/<name>` (the validator takes a site-root path, not a bare site name)
- `node tools/commit-step.mjs status [phase|step-id]`

## Exclusions

Do not search or edit `node_modules/`, `build/`, `cms/dist/` or `sites/*/cms/` (generated copies), `cms/src/vendor/` (byte-identical vendored file), or generated `data/` and `img/` directories except through the tools that generate them.

## Reading rule

Do not load all of `Architecture.md`; read only the sections a step cites, using the heading text to find them.

## Handoff rule

At the start of a session read `docs/PROGRESS.md`; at the end of every step update it and commit through the tool; at the end of a phase stop.

## Windows reserved names
Never redirect output to `nul`, `con` or `aux`, and never create files with those names. The shell here is not cmd; `> nul` creates a real file named `nul` that git cannot add (this broke a commit on 2026-12-21). Discard output with `| Out-Null` only if the shell is PowerShell, otherwise let it print.
