# Project instructions

This project is the CMS-First MVP: a reusable static client-side catalogue module plus two fictional demo sites. `Architecture.md` is the specification and single source of truth for what to build (where it and `Instructions.md` disagree, `Architecture.md` wins and the discrepancy is reported, not silently resolved). `docs/PROGRESS.md` is the handoff file that carries state between sessions.

## Rules

- Follow `Architecture.md`; never reopen settled decisions. If it is ambiguous or contradictory, stop the step, write the question into `docs/PROGRESS.md` under *Open questions*, and continue only with work that does not depend on the answer.
- Exactly one runtime dependency: `minisearch` at the exact pinned version. Allowed devDependencies are exactly `ajv`, `sharp`, `playwright`, `acorn` (exact versions). Adding any other package or any version range requires the user's approval first.
- Source constraints: ES2020 syntax, native ES modules, no bundler, transpiler or minifier, none of the banned APIs or CSS features (`Architecture.md` 4.3). Run `npm run lint:source` and `npm run lint:css` after every code step.
- Only `core/search.js` may import MiniSearch; `cms/src/vendor/minisearch/minisearch.js` is never edited.
- No real business or customer data; fictional brands and shops only.
- Scope A only: no POS Worker, Sync API, CPC, Publisher, backend, database, authentication or framework.
- Invent no names: file names, directories, modules and exports are exactly those of `Architecture.md` sections 3 and 5. No extra top-level directories.
- History rules are safety rules: never call `history.back()`, `forward()` or `go()`, write nothing into `history.state`, and pass the current state unchanged to every `pushState`/`replaceState`.
- No tuning of search ranking: boosts, options and the deterministic tie-break are as specified; no custom re-scoring.
- One step at a time: after each step run its tests, fix failures, update `docs/PROGRESS.md`, and stop at the step boundary if the step says so.
- Never hide a failing test: no skipping, no weakening an assertion to pass.
- Do not edit `Architecture.md` or `Instructions.md`; report specification errors to the user.
- Report measured numbers honestly, including misses. Targets are not results.
- Anything needing a real GitHub Pages deployment, a real device, or the network is **manual** and left to the user; never fabricate its result.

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
- `npm run validate -- <site>`

## Exclusions

Do not search or edit `node_modules/`, `build/`, `cms/dist/` or `sites/*/cms/` (generated copies), `cms/src/vendor/` (byte-identical vendored file), or generated `data/` and `img/` directories except through the tools that generate them.

## Reading rule

Do not load all of `Architecture.md`; read only the sections a step cites, using the heading text to find them.

## Handoff rule

At the start of a session read `docs/PROGRESS.md`; at the end of every step update it; at the end of a phase stop and wait for the user.
