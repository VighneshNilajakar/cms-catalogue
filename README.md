# CMS Catalogue (CMS-First MVP)

A reusable, static, client-side product catalogue module (Scope A) plus two fictional demo sites. The catalogue is mounted into a host page, loads a validated JSON snapshot (manifest + catalogue + stock + taxonomy) over HTTP, and renders search, filters, sorting and a product dialog. There is no backend, no database, no authentication, no POS/Sync/Publisher runtime, and no framework.

The specification and single source of truth is [`Architecture.md`](Architecture.md). Implementation/handoff state is in [`docs/PROGRESS.md`](docs/PROGRESS.md). Site integration steps are in [`docs/integration.md`](docs/integration.md).

## Scope

- **In scope (A):** static CMS module (`cms/src` → `cms/dist`), contract/schemas, validator + generator + dev server, two demo sites (`sites/sunrise-kirana`, `sites/shree-stationery`), tests and docs.
- **Out of scope (B, not built):** POS Worker, Sync API/CPC, Publisher backend, real-time sync, admin UI, quantity exposure. The data contract is designed to be forward-compatible, but only the contract/validator side exists in this MVP.

## Repository layout (product)

- `cms/src/` — CMS source (ES modules + CSS). `cms/dist/` — built copy (generated). `cms/src/vendor/minisearch/` — byte-identical vendored MiniSearch (only `core/search.js` imports it).
- `sites/<name>/` — demo site roots (each is a deployable site root with `cms/`, `config/`, `data/`, `img/`, `assets/`).
- `schemas/` — JSON Schemas (v1 contract). `fixtures/` — valid/invalid fixtures and scenarios.
- `tools/` — build/vendor/validate/generate/serve/lint/perf scripts.
- `tests/` — unit, integration, browser tests. `docs/` — contract, traceability, perf, checklists.

## Commands

```sh
npm test                 # node --test (unit + integration + browser suites as discovered)
npm run test:unit
npm run test:integration
npm run test:browser
npm run lint:source
npm run lint:css
npm run build            # builds cms/dist (VERSION + FILES.sha256)
npm run vendor           # vendors cms/dist into each site under sites/
npm run vendor:lib       # refreshes vendored MiniSearch from the pinned dependency
npm run serve -- <siteDir>   # serves a site root at / (e.g. sites/sunrise-kirana)
npm run validate -- sites/<name>
npm run test:perf        # performance harness (writes docs/perf-results.md); not part of npm test
```

## Development notes

- Runtime dependency: `minisearch` (exact pinned version). Dev deps: `ajv`, `sharp`, `playwright`, `acorn` (exact versions). No other packages.
- Source is ES2020 browser-native ES modules (no bundler/transpile). Generated image bytes are platform-dependent; tests compare format/size/ids, not bytes.
- Demo data is fictional. Do not add real business/customer data.

See [`docs/integration.md`](docs/integration.md) for the host integration contract and [`docs/deploy-check.md`](docs/deploy-check.md) / [`docs/device-checklist.md`](docs/device-checklist.md) for the manual deployment/device checks (pending user execution).