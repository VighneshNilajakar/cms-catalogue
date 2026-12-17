# Architecture.md — CMS-First MVP: Technical Architecture

**Document status:** Revision 2.5, complete. Revision 2.4 plus the user's approved wording fix to 15.4 (Q2; 18.6). Revision 2.4 was Revision 2.3 plus the user's approved resolution of PSC-1 (the AC-36 wording; 18.6). Revision 2 plus two targeted correction passes (second round: history, search ranking semantics, publication snapshot consistency; third round: history marker removed, host history state preserved, publication ordering versus deployment visibility; fourth round: producer-side publication wording, host navigation contract; fifth round: AC-36 clarification, 18.6). Supersedes the draft of 2026-12-11.
**Date:** 2026-12-13
**Authority order:** (1) Architecture v0.4, the approved baseline; (2) the previous `Architecture.md` draft; (3) the explicit decisions of the 2026-12-12 revision brief, which supersede any conflicting text in (1) or (2).
**Companion document:** `Instructions.md` (OpenCode playbook), Revision 2.5, written against this revision (section 18.7).

This document stands on its own. It is a specification, not an implementation: it contains no application source code. Short pseudocode appears only where behaviour would otherwise be ambiguous.

## 0. How to read this document

### 0.1 Tags and identifiers

| Tag | Meaning |
|---|---|
| **[C]** | Confirmed: approved in Architecture v0.4 or explicitly decided in the 2026-12-12 brief |
| **[D]** | Deferred: explicitly out of the MVP, with a scope boundary (register in 18.3, ids `D-nn`) |
| `AD-nn` | An architecture decision. All are listed in the Architecture Decision Register (18.2) |
| `CR-nn` | A cross-file integrity rule owned by the pre-publication validator (6.12) |
| `AC-nn` | An acceptance criterion (14.6) |
| `F-nn` | A failure mode (13) |
| `T-…` | A named test |

The earlier tags `[R]` (recommended), `[A]` (assumption), `[O]` (open question) and `[PoC]` (proof of concept) are **retired**. Every item that carried one was reviewed and either became a decision (`AD-nn`), a deferral (`D-nn`), an environment assumption with a stated verification (18.4), or a measured test with an acceptance criterion (14). The disposition of each is in 18.6.

**Status of "Approved" in the register:** a decision marked Approved is part of this architecture. The `Source` column states whether it was confirmed by you (brief or v0.4) or decided by the architect in this revision. The whole document is still subject to your approval.

### 0.2 Section map (brief → this document)

| Brief section | This document |
|---|---|
| 2.1 Project Overview | 1 |
| 2.2 System Architecture | 2 |
| 2.3 Repository Architecture | 3 |
| 2.4 Technology Stack | 4 |
| 2.5 Component-Level Technical Design | 5 |
| 2.6 Data Architecture and Contracts | 6 |
| 2.7 Data Loading and Runtime Behaviour | 7 |
| 2.8 Search, Filtering and Sorting | 8 |
| 2.9 Freshness and Stale Data | 9 |
| 2.10 Image Architecture | 10 |
| 2.11 CSS and Website Isolation | 11 |
| 2.12 URL State and Browser Behaviour | 12 |
| 2.13 Failure Modes and Recovery | 13 |
| 2.14 Performance and Testing Architecture | 14 |
| 2.15 Deployment and Reuse | 15 |
| 2.16 Future Compatibility | 16 |
| Decision register, deferrals, assumptions, audit | 18 |
| Appendices | 17 |

---

## 1. Project overview

### 1.1 Purpose

A reusable, client-side catalogue module (the **CMS**) that embeds in an independent static business website and renders that business's product catalogue from published JSON files. Customers browse, search and filter products and see the selling price and a coarse availability label. There is no ordering.

The CMS is the first deliverable of a larger system (POS Worker, Sync API, Central Product Catalog, Publisher). Those are **not built now**. They will later produce exactly the files this CMS consumes.

The CMS never sees the Central Product Catalog (CPC). It consumes one **business-specific derivative** of it: the published catalogue, stock and taxonomy files of one business. **[C]**

### 1.2 MVP objectives

1. A shared CMS codebase that renders a catalogue from the v1 public JSON contract.
2. Two independent fictional demo websites using the same CMS build with different configuration, datasets, branding and layout, each shaped like a GitHub Pages **User Site** deployed at the root of its domain. **[C]**
3. A frozen v1 data contract (JSON Schemas plus cross-file rules) that a future Publisher can target, and a pre-publication validator that proves the dummy data conforms.
4. Correct, tested handling of availability, freshness, images, search, filtering, URL state, failures and CSS isolation.
5. Measured, not assumed, performance for catalogues of up to **10,000 products**.

### 1.3 Scope and exclusions

| In scope **[C]** | Excluded |
|---|---|
| Product listing, cards, product detail dialog | Ordering, cart, checkout, payments, delivery, WhatsApp ordering |
| Names, descriptions, brand, price, availability label | Customer accounts |
| Categories (top level plus one sub-level), attributes (display only) | Attribute facets |
| Search over name, brand, category using MiniSearch | Typo correction, fuzzy matching, transliteration, multilingual search, description search, attribute search, pack-size search |
| Category filter, availability filter, sorting | Shop-closure, holiday or business-hours logic |
| Last-updated line and stale-data banner | Publisher, GitHub integration, CDN set-up |
| Images (WebP, hashed, resolver, fallback) | POS Worker, Sync API, CPC, authentication, onboarding |
| URL state, accessibility basics, failure containment, CSS isolation | Backend, database, framework, bundler |
| Two demo sites, dummy-data generator, pre-publication validator, tests | Real customer or business data; SEO |

### 1.4 System boundaries

- **Inside:** the CMS module, site configuration, the published data contract, the image resolver, development tooling, tests and two demo sites.
- **Outside, interface only:** whatever produces `data/` and `img/`. Today that is the dummy-data generator; later it is the Publisher. The only interface is the v1 contract (section 6).
- **Outside, never touched:** the business website shell (header, navigation, footer, contact details, branding, other content, the host's own URL fragments and query parameters). The CMS renders only inside one host-provided container.

### 1.5 Architectural principles

| # | Principle |
|---|---|
| P1 | **Render, don't decide.** The CMS renders supplied facts (price, availability status, timestamp). It never derives availability from quantity and never infers shop status. **[C]** |
| P2 | **One origin at runtime.** Browser requests go to the site's own origin. No CPC, Sync API or CMS server. **[C]** |
| P3 | **The contract is the only interface.** Producers and the CMS agree only on the files in section 6. |
| P4 | **Public means public.** Everything under `data/` is public. Quantities, cost, supplier, MRP and POS internals never enter it. **[C]** |
| P5 | **Last good data wins.** A failed sync, publication, fetch or refresh never removes data already shown. |
| P6 | **Contain failure.** CMS failure never breaks the host page. |
| P7 | **Never show incomplete data as complete.** The catalogue, stock and taxonomy files are required together. A dataset is replaced as a whole (data, index, freshness) or not at all. |
| P8 | **Pure core, thin UI.** Logic testable without a DOM lives in DOM-free modules. |
| P9 | **Validate before publication; guard at runtime.** Contract conformance is proven by the producer side. The CMS applies only the minimum guards needed to avoid runtime failure and unsafe output, and does not repair data. |
| P10 | **One runtime dependency, pinned and vendored.** MiniSearch is the only third-party code that runs in the browser. No framework, no bundler, no CDN. |
| P11 | **Explicit over clever.** Simple algorithms with documented behaviour. |

### 1.6 Requirement traceability (Architecture v0.4 §11.1)

| v0.4 # | Requirement | Where |
|---|---|---|
| 1 | Availability states `in` / `low` / `avail`, labels In Stock / Few Left / Available | 6.7, 17.2 |
| 2 | POS Worker classifies; CMS renders; no quantities in the CMS | 6.7, 6.8 |
| 3 | Zero quantity or invalid status is never shown as available | 6.8 |
| 4 | Threshold configurable at the POS Worker, not in the CMS | 16, AD-55 |
| 5, 6 | `lastSyncAt` semantics; last published data stays visible | 9, 6.3 |
| 7 | Image ids validated, no paths, WebP, hashed, CDN path | 10 |
| 8 | Search over brand, category, name; no fuzzy, multilingual, pack-size | 8 |
| 9 | Shell/CMS isolation; survives CMS failure | 5.1, 11 |
| 10 | Vendored, version-pinned CMS | 15 |
| 11 | Product detail dialog | 5.9, 12 |
| 12 | Top level plus one sub-level categories | 6.4 |
| 13 | No SEO requirement | 1.3 |
| 14 | 36-hour stale threshold | 9 |
| 15 | Bearer token, persisted outbox | 16 (Scope B, not built) |
| 16 | Prototype scope: two fictional sites, shared CMS, no live integration | 1.2, 1.3 |
| 17 | Banner text exactly `Stock information may be out of date.` | 9 |
| 18 | Banner triggered by data age only | 9 |

### 1.7 State of decisions

There are **no unresolved MVP architecture decisions**. Everything deferred is a future-phase feature with a scope boundary (18.3). Things that need action from you are listed in 18.5; none is an architecture decision.

---

## 2. System architecture

### 2.1 System context

```
   Customer
      |  taps / types
      v
+----------------------------------------------+
| Browser (baseline B1; low-end Android is the |
| performance target)                          |
+----------------------+-----------------------+
                       | HTTPS GET, static files only
                       v
+----------------------------------------------------------------------+
| GitHub Pages USER SITE, served at the ROOT of its domain             |
|   https://<username>.github.io/   or   https://www.<business>.com/   |
|   (repository named <username>.github.io; custom domain via CNAME)   |
|                                                                      |
|   /index.html  /assets/        site shell (site-owned)               |
|   /cms/                        vendored CMS incl. MiniSearch         |
|   /config/site.config.json     one configuration file                |
|   /data/                       manifest + 3 hashed JSON files        |
|   /img/                        hashed WebP images                    |
|   /.nojekyll   /CNAME                                                |
+----------------------------------------------------------------------+
                       ^ writes files (build time now / Publisher later)
                       |
        +--------------+------------------------------+
        | Producer of data/ and img/                  |
        |  now:   tools/gen-data.mjs (dummy data)     |
        |  later: CPC + Publisher (NOT BUILT)         |
        +---------------------------------------------+

 Not present at runtime and not built now:
 POS Worker, Sync API, CPC, Publisher.  No runtime path from the browser to any of them.
```

### 2.2 Component architecture (runtime, one page)

```
 Host page (site-owned)                         CMS (vendored in /cms/)
+-----------------------------+      +----------------------------------------------------+
| header / nav / footer       |      | cms.js   public entry: mountCatalogue()            |
| contact info                |      |    |                                               |
| host fragments, host params |      |    v                                               |
|                             |      | app.js   instance controller                       |
| <section id="catalogue"     | mount|    |  lifecycle, events, orchestration             |
|          class="cms-root">  |----->|    |                                               |
|   static fallback content   |      |    +--> ui/      (DOM; imports core only)          |
| </section>                  |      |    |      shell, controls, cards, dialog,          |
|                             |      |    |      banner, errors, dom helper               |
| <script type=module>        |      |    |                                               |
+-----------------------------+      |    +--> core/    (DOM-free; testable in Node)      |
                                     |           contract, config, guards, loader,        |
                                     |           dataset, i18n, images, freshness,        |
                                     |           search, query, state, format             |
                                     |                  |                                 |
                                     |                  +--> vendor/minisearch/ (search.js only)
                                     +----------------------------------------------------+
                                                      |  fetch (same origin)
                                                      v
        /config/site.config.json   /data/manifest.json   /data/taxonomy.<h>.json
        /data/catalog.<h>.json     /data/stock.<h>.json  /img/<id>_<w>.webp   /cms/i18n/en.json
```

### 2.3 Component responsibility table

| Component | Responsibility | Must not |
|---|---|---|
| `cms.js` | Public entry. Feature detection. Single-instance registry. Resolves the strings URL via `import.meta.url`. Never throws or rejects to the host | Contain logic beyond entry concerns |
| `app.js` | Owns one instance: lifecycle, orchestration (load → build snapshot → render), events, `refresh()`, `destroy()`, update checks, hands each module only its configuration section | Parse data formats; build DOM details |
| `core/contract.js` | Single source of constants: patterns, enums, limits, supported schema versions, error codes, defaults | Import anything |
| `core/config.js` | Validate the single configuration file; apply defaults to optional keys; reject unsafe or missing mandatory keys; return the six sections | Fetch |
| `core/guards.js` | Minimum structural guards on manifest, taxonomy, catalogue and stock entries (6.11). Not a schema engine | Throw; repair data |
| `core/loader.js` | Fetch JSON with timeout, retry, abort. Staged loading. No DOM | Touch the DOM |
| `core/dataset.js` | Join catalogue and stock, resolve categories, apply the visibility rule, produce the eligible product set | Fetch; render |
| `core/i18n.js` | Language-map resolver, string table lookup, built-in fallback strings | Fetch |
| `core/images.js` | Image id validation and URL resolution | Accept paths from data |
| `core/freshness.js` | Timestamp parsing, freshness state, timestamp formatting | Read the clock (it is injected) |
| `core/search.js` | The only module that imports MiniSearch. Normalisation, tokenisation, chunked index build, query | Know about the DOM |
| `core/query.js` | Compose search results with category filter, availability filter, sorting and counts | Know about the DOM |
| `core/state.js` | UI state, URL parse and serialise (byte-preserving), history decisions as data | Call `history` directly |
| `core/format.js` | Price, unit and attribute formatting | Know about the DOM |
| `ui/*` | Build and update DOM from state; event wiring; dialog; banner; loading and error panels | Contain business rules |
| `vendor/minisearch/` | Byte-identical copy of the pinned MiniSearch ES build, its licence, its provenance record | Be edited |
| `styles/cms.css` | All CMS styling, scoped under `.cms-root` / `.cms-*` | Style anything outside the container |
| `i18n/en.json` | UI strings, including the banner text | Contain logic |
| `schemas/*.json` | Authoritative machine-readable contract (producer side) | Ship to browsers |
| `tools/*` | Generator, pre-publication validator, vendoring, lint, dev server | Be imported by the CMS |

### 2.4 Dependency rules

```
cms.js -> app.js -> ui/*  -> core/*
                 -> core/*
core/*  -> core/*                (acyclic; contract.js is a leaf)
core/search.js -> vendor/minisearch/minisearch.js     (the ONLY import of vendor code)
ui/*    -> ui/*, core/*
```

Prohibited:
- `core/*` importing `ui/*`.
- `core/*` using `document`, `window`, `history`, `location` or `localStorage` at import time or inside exported pure functions. Browser objects are passed in as arguments.
- Any module other than `core/search.js` importing from `vendor/`.
- Any import from outside `cms/src/`, any bare-specifier import, any URL import.
- Any runtime dependency other than MiniSearch.
- A module reading a configuration section it was not given (5.4, AD-27).

A test enforces these rules (14.4).

### 2.5 Data-flow diagrams

**Build time (dummy data now; the Publisher later produces the same output):**

```
tools/gen-data.mjs --site <name> --seed <n> --count <n>
   | 1. generate taxonomy, products, stock (deterministic PRNG)
   | 2. render placeholder images (sharp) -> img/<id>_<w>.webp
   | 3. serialise canonical JSON; hash -> file names
   | 4. stage the complete candidate snapshot, including its manifest (data files, images, manifest.json), in a staging area
   v
tools/validate.mjs   (JSON Schemas + cross-file rules CR-01..CR-13, on the WHOLE snapshot)   --fail--> stop, publish nothing
   | 5. only after validation passes: publish data files and images first, then write manifest.json LAST
   |    (file order inside one commit or deployment is NOT a guarantee; hashed immutable files + 7.6 are, 6.3.1)
   v
sites/<name>/data/*   sites/<name>/img/*      (the later Publisher follows the same order, 6.3.1)
```

**Runtime (one page view):**

```
mountCatalogue(el, {configUrl?})
  |-- feature check ----------------- fail --> unsupported panel
  |-- show LOADING state; fetch config and strings in parallel
  |-- config: mandatory keys valid? ------------- fail --> fatal config panel
  |-- fetch manifest (no-cache) ----------------- fail --> fatal panel (retry)
  |-- schemaVersion supported? ------------------ fail --> fatal "needs an update" panel
  |-- fetch taxonomy + catalogue + stock IN PARALLEL ---- any fails --> fatal panel (retry)
  |-- guards -> join -> eligibility -> eligible product set
  |-- build MiniSearch index (chunked, async) --- fail --> fatal panel (retry)
  |-- assemble SNAPSHOT { manifest, taxonomy, dataset, index, freshness }
  |-- render controls + freshness + first page of cards;  dispatch cms:ready
  v
user input -> state -> query (MiniSearch -> category -> availability -> sort) -> render list
            -> URL update (replace/push)  <-- popstate
refresh:  build a NEW snapshot off to the side -> swap atomically  |  on failure keep the old one
```

### 2.6 Elements overview

| Element | Summary | Detail |
|---|---|---|
| CMS core | DOM-free modules | 5 |
| Website integration layer | One container, one entry function, events, fallback content | 5.1, 11 |
| Site configuration | One file `config/site.config.json`, six sections | 6.2 |
| Manifest | Mutable entry point: versions, timestamps, file list, image config | 6.3 |
| Taxonomy | Categories (two levels) and attribute definitions | 6.4 |
| Catalogue | All product facts for the business in one hashed file | 6.5 |
| Stock | Price and availability status in one hashed file | 6.6 |
| Images | Hashed WebP, validated ids, same-origin | 10 |
| Search | MiniSearch index built from eligible products | 8 |
| Filtering and sorting | Category, availability chips, sort | 8 |
| Product dialog | Native `<dialog>` with fallback; URL parameter `cms-product` | 5.9, 12 |
| URL state | Namespaced query parameters; host fragments untouched | 12 |
| i18n readiness | Language maps, string table, no switcher | 5.5 |
| Runtime handling | Minimal guards, loading and failure states, events, diagnostics | 7, 13 |

---

## 3. Repository architecture

### 3.1 Tree

```
cms-catalogue/
├─ package.json                  # "type":"module"; scripts; dependencies = { minisearch } only
├─ package-lock.json             # committed
├─ README.md
├─ Architecture.md
├─ Instructions.md
├─ .gitignore                    # node_modules/, build/
├─ cms/
│  ├─ VERSION                    # CMS semantic version; initial value 1.0.0 (approved, 18.6)
│  ├─ src/                       # SHARED CMS SOURCE (the only place CMS logic lives)
│  │  ├─ cms.js
│  │  ├─ app.js
│  │  ├─ core/    contract.js config.js guards.js loader.js dataset.js i18n.js
│  │  │           images.js freshness.js search.js query.js state.js format.js
│  │  ├─ ui/      dom.js shell.js controls.js cards.js dialog.js banner.js errors.js
│  │  ├─ vendor/minisearch/   minisearch.js  LICENSE.txt  PROVENANCE.json
│  │  ├─ styles/cms.css
│  │  └─ i18n/en.json
│  └─ dist/                      # CMS DISTRIBUTION (generated, committed)
├─ schemas/                      # CONTRACT: JSON Schemas (producer side only)
│  ├─ common.v1.json  manifest.v1.json  taxonomy.v1.json
│  └─ catalog.v1.json  stock.v1.json  site-config.v1.json
├─ tools/                        # DEVELOPMENT TOOLING (never imported by the CMS)
│  ├─ gen-data.mjs  validate.mjs  vendor.mjs  vendor-lib.mjs  build-cms.mjs  check-vendor.mjs
│  ├─ lint-source.mjs  lint-css.mjs  serve.mjs
│  └─ lib/  rng.mjs  canonical.mjs  images.mjs  crossfile.mjs  contrast.mjs
├─ sites/                        # TWO INDEPENDENT DEMO SITES; each folder = the root of a Pages User Site
│  ├─ sunrise-kirana/
│  │  ├─ index.html  assets/site.css  .nojekyll
│  │  ├─ config/site.config.json
│  │  ├─ cms/                    # vendored copy (generated by tools/vendor.mjs)
│  │  ├─ data/                   # generated
│  │  └─ img/                    # generated
│  └─ shree-stationery/          # same layout; different theme, data and layout;
│                                # deliberately aggressive host CSS for isolation tests
├─ fixtures/
│  ├─ contract/valid/            # must pass tools/validate.mjs
│  ├─ contract/invalid/          # must fail it, one defect per file
│  └─ scenarios/                 # small mini-sites for browser failure and freshness tests
├─ tests/
│  ├─ unit/        # node:test, DOM-free modules
│  ├─ integration/ # node:test, tools, contract, vendoring, loader against serve.mjs
│  ├─ browser/     # node:test + Playwright
│  └─ helpers/
├─ docs/
│  ├─ contract-v1.md             # human-readable summary of the contract
│  ├─ deploy-check.md            # manual GitHub Pages / custom-domain verification checklist
│  └─ device-checklist.md        # manual real-device checklist
└─ build/                        # gitignored: large perf datasets, reports
```

### 3.2 Directory and file table

| Path | Purpose | Contents / responsibility | Depends on | Owner |
|---|---|---|---|---|
| `package.json` | Manifest | Scripts, `engines`, `dependencies` containing **only** `minisearch` at an exact version, `devDependencies` (4.1) | none | Tooling |
| `cms/src/` | Shared CMS source | Runtime code only: no tests, no tooling, no site data | itself, `vendor/` | CMS |
| `cms/src/core/` | DOM-free logic | Modules of 2.3 | `contract.js`, `vendor/` (search only) | CMS |
| `cms/src/ui/` | DOM and events | Modules of 2.3 | `core/*` | CMS |
| `cms/src/vendor/minisearch/` | Pinned library | `minisearch.js` (byte-identical to the npm package's `dist/es/index.js`), `LICENSE.txt`, `PROVENANCE.json` (15.4) | none | Dependency |
| `cms/src/styles/cms.css` | Scoped styles | Rules only under `.cms-root` / `.cms-*` (plus one `html.cms-modal-open` rule) | none | CMS |
| `cms/src/i18n/en.json` | UI strings | Section 17.2 | none | CMS |
| `cms/dist/` | Distribution | Verbatim copy of `src/` plus `VERSION` and `FILES.sha256`. Never edited by hand | `cms/src` | CMS |
| `schemas/` | Contract | JSON Schema 2020-12, one file per document type, `common.v1.json` for shared definitions | none | Contract |
| `tools/gen-data.mjs` | Dummy-data generator | Deterministic taxonomy, catalogue, stock, images, manifest | `tools/lib/*`, `sharp` | Tooling |
| `tools/validate.mjs` | **Pre-publication validator** | Validates a site's `config/` and `data/` against schemas plus CR-rules. Non-zero exit on failure | `ajv`, `schemas/` | Tooling |
| `tools/vendor.mjs` | Site vendoring | Copies `cms/dist/` into `sites/<name>/cms/` | `cms/dist` | Tooling |
| `tools/vendor-lib.mjs` | Library vendoring | Copies the pinned MiniSearch file and licence from `node_modules`, writes `PROVENANCE.json` (15.4) | `node_modules/minisearch` | Tooling |
| `tools/build-cms.mjs` | Distribution build | Copies `cms/src/` to `cms/dist/`; writes `VERSION`, `FILES.sha256` | `cms/src` | Tooling |
| `tools/check-vendor.mjs` | Reuse guard | Every site's `cms/` is byte-identical to `cms/dist/` | `cms/dist` | Tooling |
| `tools/lint-source.mjs` | Syntax and API guard | Parses `cms/src/**/*.js` as ES2020 modules; scans for banned APIs (4.3); parse-only check of `vendor/` | `acorn` | Tooling |
| `tools/lint-css.mjs` | CSS scope guard | Rules of 11.3 | none | Tooling |
| `tools/serve.mjs` | Dev and test server | Node `http` only; one site root served **at `/`**; gzip; cache headers | Node built-ins | Tooling |
| `tools/lib/*` | Helpers | PRNG, canonical JSON and hashing, image generation, cross-file rules, contrast | `sharp` (images only) | Tooling |
| `sites/<name>/` | A deployable site root | Exactly what would be the content of a `<username>.github.io` repository | vendored `cms/` | Site |
| `sites/<name>/config/site.config.json` | CMS configuration | Section 6.2 | schema | Site |
| `sites/<name>/cms/` | Vendored CMS | Identical across sites. Never edited in place | `cms/dist` | Generated |
| `sites/<name>/data/`, `img/` | Published data and images | Generated now, Publisher-written later | contract | Data |
| `fixtures/`, `tests/`, `docs/`, `build/` | Test data, tests, documentation, scratch | as named | | Tests / Docs |

### 3.3 Separation rules

- **Shared source** (`cms/src`) holds all CMS logic. **Distribution** (`cms/dist`) is a generated copy. **Vendored copies** (`sites/*/cms`) are generated copies of `dist`.
- **Website-specific** things live only in `sites/<name>/`. There is zero site-specific logic in CMS source. `check-vendor` proves every site runs byte-identical CMS code.
- **Schemas** live only in `schemas/` and never ship to browsers.
- **Tooling** never imports `cms/src` (tests may import `core/*`). `cms/src` never imports tooling.
- **Tests** never edit sources or data under `sites/`.

---

## 4. Technology stack

### 4.1 Selections

| Layer | Choice | Justification | Source |
|---|---|---|---|
| CMS language | Vanilla JavaScript, **ES2020 syntax** | Baseline B1 (4.2) runs it natively | AD-29 |
| Modules | Native ES modules, no bundler, no transpiler, no minifier | Self-contained distribution; nothing to break | [C] |
| Styling | Plain CSS with custom properties | | [C] |
| Search | **MiniSearch 7.2.0**, pinned, vendored; the **only runtime dependency** | Approved exception to the no-runtime-dependency assumption | [C] AD-08 |
| Data | JSON | | [C] |
| Contract | JSON Schema 2020-12 | Machine-checkable producer contract | [C] |
| Hosting | GitHub Pages User Site at the domain root; static files only | | [C] AD-01 |
| Runtime backend | None | | [C] |
| Node.js (tooling only) | 20 or newer | `node:test` is stable from 20 | AD-49 |
| Unit and integration tests | `node:test` | | [C] |
| Pre-publication validator (dev) | `ajv` (2020-12 build), **tooling only, never shipped, never in `cms/`** | The contract is JSON Schema; hand-writing a second interpretation would drift. It is the reference validator the future Publisher reuses | AD-06 |
| Image encoder (dev) | `sharp` | Node has no WebP encoder; needed to generate contract-compliant placeholder images | AD-49 |
| Browser tests (dev) | `playwright` (library) driven from `node:test` | CSS isolation, dialog focus, history, CPU and network throttling need a real browser | AD-52 |
| Syntax guard (dev) | `acorn` | Enforces the ES2020 and banned-API rules mechanically | AD-49 |
| Dev server | `tools/serve.mjs` (Node `http`, `zlib`) | No dependency; needed for gzip, cache-header and root-origin simulation | AD-49 |

**Runtime dependencies: exactly one.** `package.json` lists `minisearch` under `dependencies` at an exact version (no range operators), and nothing else. MiniSearch is a **runtime** dependency because the browser executes it; npm is only the acquisition mechanism, and the browser never contacts npm or any CDN. A test asserts the exact dependency set (14.4).

### 4.2 Browser compatibility baseline (B1) **[AD-29]**

| Browser | Minimum |
|---|---|
| Chrome, Chromium-based browsers, Android WebView | 80 (February 2020) |
| Edge (Chromium) | 80 |
| Firefox | 78 |
| Safari, iOS Safari | 14 |

Rationale: all ES2020 syntax used (`?.`, `??`, `import.meta`, dynamic features avoided), Unicode property escapes (`\p{L}`, used by MiniSearch itself), `Intl.NumberFormat` currency formatting, `history.pushState`, `fetch`, `AbortController`, `URL`, `URLSearchParams`, `Promise`, `Map`, `Set`, `Array.prototype.flatMap` (used by MiniSearch) and `Object.fromEntries` are available in every row. B1 is a *minimum*; current evergreen browsers are the primary test targets.

**Required browser features** (checked at mount, F-01): `fetch`, `Promise`, `Map`, `Set`, `URL`, `URLSearchParams`, `AbortController`, `history.pushState`, `Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.Collator`, `String.prototype.normalize`.

**Optional features with fallbacks:** `HTMLDialogElement.showModal` (absent in Safari before 15.4 → fallback modal, 5.9); `requestIdleCallback` (absent in Safari → `setTimeout`).

**Below baseline (AD-30):**
- A browser that cannot parse the module graph (for example Chrome before 80, which does not understand `?.`) fails to load `cms.js`. The CMS never runs, and **the host's static fallback content stays visible and the host page is unaffected**. No CMS error panel is possible in this case.
- A browser that parses the code but fails the feature check shows the panel `This catalogue needs a newer browser.` (F-01).
- Neither case is tested with Playwright, which ships a current engine. They are covered by the lint (syntax and API rules), the feature-check unit test with stubbed globals, and the manual device checklist (`docs/device-checklist.md`).

### 4.3 Language and API constraints

**Syntax:** ES2020 modules. `acorn` parses `cms/src/**/*.js` with `ecmaVersion: 2020`. Not allowed because they exceed B1 or the rules below: class fields and private members, numeric separators, top-level `await`, logical assignment (`||=`), `Array.prototype.at`, regex `d` flag.

**Banned APIs (lint, by identifier scan):** `String.prototype.replaceAll`, `Promise.any`, `structuredClone`, `Array.prototype.at/findLast`, `Object.hasOwn`, `AbortSignal.timeout`, `crypto.randomUUID`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, `setTimeout` or `setInterval` with a string argument.

**Allowed (all within B1):** `fetch`, `Promise` (including `allSettled`), `AbortController`, `URL`, `URLSearchParams`, `Intl.*` listed above, `Map`, `Set`, `Object.entries/values/fromEntries`, `Array.prototype.flat/flatMap/includes`, `async`/`await`, optional chaining, nullish coalescing, `import.meta.url` (entry module only), `CustomEvent`, `history.pushState/replaceState`, `matchAll`, `globalThis`.

**Vendored library:** `vendor/` is exempt from the identifier scan but must parse as ES2020 and contain no `import` statements and no network calls (15.4).

**CSS constraints (B1):** do not use `aspect-ratio`, `:focus-visible`, `inset`, flex `gap`, `:is()`, `:where()`, `:has()`, container queries or nesting. Use grid with `gap`, padding-ratio boxes, `:focus`.

**Security rules:** DOM is built with `createElement`, `textContent` and `setAttribute`. No HTML from data is ever parsed. Descriptions are plain text. URLs that the CMS fetches are built only from validated paths (6.1, 10). The CMS makes no requests to any other origin.

---

## 5. Component-level technical design

Notation: `Issue = { code, severity: "warn" | "error", where, id?, message }`. `Result = { ok: true, value } | { ok: false, error: { code, status?, message } }`. Exported names are the **public interfaces between modules** and are fixed by this document; internal helpers are free.

### 5.1 CMS mounting API and website integration contract **[C]**

**Host markup contract** (root-relative paths, User Site at the domain root):

```html
<section id="catalogue" class="cms-root" aria-label="Product catalogue">
  <p>The product catalogue needs JavaScript. If it does not appear, please call us on 00000 00000.</p>
</section>
<link rel="stylesheet" href="/cms/styles/cms.css">
<script type="module">
  import { mountCatalogue } from "/cms/cms.js";
  mountCatalogue(document.getElementById("catalogue"));
</script>
```

| Rule | Detail |
|---|---|
| Container | The host provides exactly one element with class `cms-root`. The CMS renders only inside it |
| Fallback content | The container's existing children are the static fallback. They stay visible if the module never runs (old browser, blocked script). When the CMS starts (feature check passed) it moves them into a detached fragment and shows its own loading state. `destroy()` restores them |
| Options | `configUrl` (string, optional, default `"/config/site.config.json"`; must match the origin-path file pattern in 6.1). There is no `cmsBase` option: the strings URL is derived from `import.meta.url` in `cms.js` (AD-28) |
| Return | `Promise<Handle>`; **never rejects**. It resolves after the initial pipeline finishes (ready or an error panel shown) |
| Handle | `{ destroy(): void, refresh(): Promise<boolean>, version: string }` |
| Instances | One per page (AD-48). A second `mountCatalogue` on the **same** container destroys the first and mounts anew. On a **different** container while one is active, that container shows an error panel with `E_MULTIPLE_INSTANCES`. Reason: URL parameters are shared page state |
| Host CSS | The host links `cms/styles/cms.css`. The CMS never injects `<style>` or `<link>` |
| Globals | No `window.*` properties, no global error handlers, no prototype changes |

### 5.2 Instance lifecycle and failure containment

```
          mountCatalogue()
                 |
            [mounting] --feature check fails--> [error: E_BROWSER_UNSUPPORTED]
                 |      (loading state visible)
        config -> manifest -> data -> index
           |                              |
      any failure                      success
           |                              |
        [error] <-- refresh()/retry --  [ready] <--- refresh ok (atomic swap) ---+
           |                              |  \                                    |
           |                              |   +--refresh()--> [refreshing] -fail-> [ready]
           |                              |                    (old snapshot kept, notice)
           +------------> destroy() <-----+
                              |
                         [destroyed]
```

| State | Meaning | Allowed calls |
|---|---|---|
| `mounting` | Initial pipeline running; loading state shown | `destroy()` |
| `ready` | Complete catalogue rendered from one consistent snapshot | `refresh()`, `destroy()` |
| `refreshing` | Replacement snapshot being built; the old one stays on screen and interactive | `destroy()` |
| `error` | Fatal initial-load failure; error panel shown; no data | `refresh()` (acts as retry), `destroy()` |
| `destroyed` | Everything released | none (`refresh()` resolves `false`) |

**Containment rules:**
1. The body of `mountCatalogue` is wrapped in `try/catch`. Any throw becomes an error panel inside the container plus `cms:error`.
2. Every async stage has its own boundary that converts failures into `Result` or `Issue` values, not exceptions.
3. Event handlers added by the CMS wrap their bodies in `try/catch` and send failures to the diagnostics log, never to `window.onerror`.
4. **Fatal on initial load (P7):** any failure of config, manifest, schema compatibility, taxonomy, catalogue, stock or index construction. The CMS never shows a partial dataset. **Recoverable at refresh:** the same failures leave the current snapshot untouched.
5. A *record* that fails a guard (6.11) is excluded from the eligible set and counted in diagnostics; it is not repaired. Pre-publication validation is responsible for preventing such records.
6. The CMS never calls `alert`, `confirm` or `prompt`, never redirects, and writes outside its container only to: the `cms_*` / `cms-product` query parameters (12), the `cms-modal-open` class on `<html>`, and inline CSS custom properties on the container. It never touches the URL path, the host's other parameters or any fragment.

**`destroy()` contract:** abort in-flight fetches; clear timers and idle callbacks; remove listeners (`visibilitychange`, `popstate`, container and dialog); close the dialog without calling `history.back()`; remove `cms-modal-open`; remove inline CSS variables; restore the container's original fallback children; remove the `cms-product` parameter from the URL with `replaceState` (passing `history.state` unchanged) **only if** the dialog was open, and leave other `cms_*` parameters (12.7). Idempotent. A host that removes the catalogue in a client-side route change calls it **before** the transition (12.3.1, AD-59); the CMS does not detect such transitions itself.

**`refresh()` contract:** 7.7.

### 5.3 Events and error codes

Dispatched on the container with `new CustomEvent(name, { detail, bubbles: true })`. Listeners must be attached before `mountCatalogue` is called. Events carry no personal data.

| Event | When | `detail` |
|---|---|---|
| `cms:ready` | After the first successful render and again after each successful `refresh()` | `{ reason: "mount" \| "refresh", version, datasetVersion, businessId, eligibleCount, catalogueCount, freshness: { state, ageHours } }` |
| `cms:error` | Any error-level condition | `{ code, severity: "fatal" \| "degraded", phase, message, recoverable: boolean, cause? }` |

Product-level warnings are not events; they go to the diagnostics log (7.8).

**Error codes** (stable identifiers, defined in `core/contract.js`):

| Code | Severity | Phase | Notes |
|---|---|---|---|
| `E_BROWSER_UNSUPPORTED` | fatal | feature check | |
| `E_MULTIPLE_INSTANCES` | fatal (that container) | mount | |
| `E_CONFIG_FETCH` | fatal | config | Configuration could not be fetched |
| `E_CONFIG_INVALID` | fatal | config | Not JSON, not an object, `schemaVersion` missing, or a mandatory key missing or unsafe (6.2) |
| `E_MANIFEST_FETCH` | fatal | manifest | |
| `E_MANIFEST_INVALID` | fatal | manifest | |
| `E_SCHEMA_UNSUPPORTED` | fatal | config or manifest | `detail.file` names which |
| `E_TAXONOMY_FETCH` / `E_TAXONOMY_INVALID` | fatal | taxonomy | |
| `E_CATALOG_FETCH` / `E_CATALOG_INVALID` | fatal | catalogue | |
| `E_STOCK_FETCH` / `E_STOCK_INVALID` | fatal | stock | |
| `E_INDEX` | fatal | search index | Index construction threw or was aborted unexpectedly |
| `E_RENDER` | fatal | render | |
| `E_STRINGS_FETCH` | degraded | i18n | Built-in fallback strings used |
| `E_REFRESH_FAILED` | degraded | refresh | Old snapshot kept; `detail.cause` holds the underlying code above |

During a **refresh** every fatal code above is reported as `E_REFRESH_FAILED` with `cause` set to the underlying code, because the old snapshot stays in use.

### 5.4 Core module designs

Each module: responsibility, interface, behaviour, errors, tests. Modules receive **only the configuration they need** (AD-27):

| Module / consumer | Receives | Never receives |
|---|---|---|
| `core/loader.js` | `paths` | other sections |
| `core/search.js` | `search` (debounce is read by `ui/controls.js` from the same section) | |
| `ui/controls.js` | `search`, `catalogue` | `paths`, `behaviour` |
| `core/query.js` | `catalogue.defaultSort`, plus arguments | |
| `ui/cards.js`, `ui/dialog.js` | `ui`, `catalogue.pageSize` | `paths` |
| `core/freshness.js` | primitive arguments (`thresholdHours` from `behaviour`; `locale` and `timezone` from `ui`, passed by `app.js`) | |
| `app.js` | all six sections; distributes as above | |

Pure functions take primitives, not whole configuration objects, where only a value or two is needed.

#### `core/contract.js`
- **Responsibility:** the single source of constants shared by runtime modules; mirrored by the schemas.
- **Exports:** `SCHEMA_VERSIONS_SUPPORTED = [1]`; `PATTERN` (pattern source strings: `id`, `categoryId`, `imageId`, `isoTimestamp`, `originPath`, `httpsOrigin`, `httpsBase`, `lang`, `dataFile`, `taxonomyFile`, `catalogFile`, `stockFile`); `RE` (compiled); `STATUSES = ["in","low","avail"]`; `LIMITS` (max name length, `MAX_PRICE = 10000000`, `MIN_PRICE = 0.01`, `SUPPORTED_MAX_PRODUCTS = 10000`); `ERROR_CODES`; `CONFIG_DEFAULTS`; `PARAMS = { q:"cms_q", cat:"cms_cat", av:"cms_av", sort:"cms_sort", product:"cms-product" }`; `OTHER_CATEGORY_ID = "__other"`; `FETCH = { timeoutMs:15000, retryDelayMs:800 }`; `FRESHNESS = { futureToleranceMs:300000, defaultThresholdHours:36 }`; `SEARCH = { maxTokens:8, maxTokenLength:40, boost:{ name:3, brand:2, category:1 }, indexChunkSize:500 }`.
- **Tests:** a parity test asserts that every pattern the runtime uses equals the corresponding `pattern` in `schemas/` (prevents drift).

#### `core/config.js`
- **Interface:** `loadConfigSections(raw) → { ok:true, sections:{ paths, ui, search, catalogue, behaviour, features }, issues } | { ok:false, error }`.
- **Behaviour:** the rules of 6.2. Mandatory keys (`schemaVersion`, `paths.data`) missing, mistyped or failing their pattern → `{ ok:false }` (fatal; **no default** is substituted for a dataset location). Optional keys that are invalid → default from `CONFIG_DEFAULTS` plus a `warn` issue. Unknown keys ignored. `ui.theme` values must match colour/length/font patterns, otherwise dropped. `ui.timezone` is checked by constructing `Intl.DateTimeFormat` in `try/catch`; invalid → default plus warn.
- **Errors:** never throws.
- **Tests:** table of every key valid, invalid and absent; theme-injection attempts (`red; background:url(x)`) dropped; failure of a mandatory key never yields defaults for `paths.data`.

#### `core/guards.js`
- **Responsibility:** the **minimum structural guards** of 6.11, not a schema engine.
- **Interface:** `guardManifest(raw) → { value|null, issues }`; `guardTaxonomy(raw) → { value|null, issues }`; `guardCatalogue(raw) → { products, skipped, issues }|null`; `guardStock(raw) → { items: Map<id,{price,a}>, skipped, issues }|null`; `isValidPrice(n) → boolean`.
- **Behaviour:** returns `null` when the file as a whole is unusable (not an object, wrong container type, wrong `schemaVersion`). Individual bad records are excluded and counted, never repaired. Unknown keys (for example a stray `qty`) are ignored and never read.
- **Errors:** never throws.
- **Tests:** table-driven valid and invalid cases per function, including the fixtures in `fixtures/contract/invalid` (each is also rejected by the validator).

#### `core/loader.js`
- **Responsibility:** all network access. DOM-free. `fetch` injected for tests.
- **Interface:** `createLoader({ fetchFn, signal, paths })` returns `loadJson(url, { noCache })`, `loadConfig(url)`, `loadStrings(url)`, `loadManifest()` (always `cache:"no-cache"`), `loadDataFile(relativePath)` (default HTTP cache). The data URL is `paths.data + relativePath`, where `relativePath` already matched a manifest file pattern.
- **Behaviour:** per-request timeout `FETCH.timeoutMs` via `AbortController` linked to the instance signal. One retry after `retryDelayMs` on network error, timeout or HTTP 5xx. 4xx is not retried. Parse failure → `{ ok:false, error:{ code:"PARSE" } }`. A 404 is distinguishable (`status:404`) for the re-sync path (7.6).
- **Tests:** fake `fetchFn`: success, 404, 500-then-200, timeout, abort, bad JSON.

#### `core/dataset.js`
- **Responsibility:** the in-memory model and the **visibility rule** (6.8).
- **Interface:** `buildDataset({ manifest, taxonomy, products, stockItems, lang, defaultLang }) → dataset` where `dataset` has:
  - `eligible: Product[]` (stable order: catalogue order)
  - `get(id) → Product | null` (eligible only)
  - `categories`: `{ topLevel[], childrenOf: Map, byId: Map }` and helpers `categoryName(id)`, `parentOf(id)`
  - `counts: { catalogue, eligible, hidden, orphanStock }`
  - `diagnostics: Issue[]` (capped, 7.8)
- **Product (eligible record):** `{ id, name, nameText, brand|null, desc|null, categoryId, parentId|null, attrs:[{key,label,text,showOnCard}], unit|null, image:{id,alt}|null, price, status }`.
- **Behaviour:** hidden reasons `no-stock-entry`, `invalid-stock-entry`. Unknown or missing category → `OTHER_CATEGORY_ID`. Duplicate product ids: first wins, later skipped plus diagnostic. Orphan stock ids counted. **No quantity exists anywhere in this model.**
- **Tests:** visibility matrix; duplicates; category fallback; attribute resolution; orphans.

#### `core/i18n.js`
- **Interface:** `resolveText(value, lang, defaultLang)` (string → itself; map → `lang` → `defaultLang` → `"en"` → first value; anything else → `""`); `createStrings(table, fallbackTable) → t`; `t(key, params?)` with `{name}` interpolation and `one`/`other` plurals; `BUILTIN_FALLBACK` (the small subset in 17.2).
- **Behaviour:** missing key → fallback table → the key itself (never empty UI, never throws).
- **Tests:** map resolution; interpolation; plurals; missing keys; parity test: `BUILTIN_FALLBACK` entries equal the same keys in `i18n/en.json`.

#### `core/images.js` — see section 10. `core/freshness.js` — see section 9. `core/search.js` and `core/query.js` — see section 8.

#### `core/state.js` and `core/format.js`
- **`state.js`:** `defaultState()`; `parseUrlState(search, known) → state` (`known` = `{ categoryIds:Set, productIds:Set|null }`); `buildUrl({ pathname, search, hash }, state) → string` (byte-preserving, 12.2); `historyAction(prev, next) → "push" | "replace" | "none"` (12.3).
- **`format.js`:** `formatPrice(price, unitText|null, { locale, currency, strings }) → string`; `formatAttributeValue(def, raw, strings)`; the price rules are in 6.14.
- **Tests:** round trip `parse ∘ build`; foreign-parameter and fragment preservation; price formatting table including an exhaustive cent-range check (6.14).

### 5.5 Internationalisation readiness **[C]** (not mandatory for MVP)

- Text fields (`name`, `desc`, category `name`, attribute `label`) accept a **string or a language map** `{ "en": "...", "kn": "..." }`. Resolution uses `ui.defaultLang`. There is **no language switcher**.
- UI strings come from `cms/i18n/en.json`, fetched from `new URL("./i18n/en.json", import.meta.url)` (resolved in `cms.js`). On failure the CMS uses `BUILTIN_FALLBACK` and reports `E_STRINGS_FETCH` (degraded).
- Sorting uses `Intl.Collator(locale, { sensitivity: "base", numeric: true })`.
- Search is **not** multilingual (8.2). Indic names render and are indexed as-is, without transliteration.
- Dummy data includes a few Kannada, Hindi and Marathi map values to prove they render without breaking layout or search.

### 5.6 UI shell and controls

The shell (`ui/shell.js`) builds this structure once per mount (all classes prefixed `cms-`):

```
section.cms-root                     (host-provided)
 └ div.cms-app
    ├ div.cms-loading                (loading state; removed at first render)   role=status
    ├ div.cms-freshness              (last-updated line OR stale banner)        role=status
    ├ div.cms-update-bar             (hidden unless an update is available)
    ├ div.cms-controls
    │   ├ label+input.cms-search     type=search
    │   ├ label+select.cms-category
    │   ├ div.cms-chips              availability chips (buttons, aria-pressed)
    │   └ label+select.cms-sort
    ├ div.cms-summary                result count (aria-live=polite) + hint buttons
    ├ div.cms-notice                 refresh-failed notice
    ├ ul.cms-grid                    product cards
    ├ div.cms-more                   "Show more" button
    └ div.cms-dialog-host            dialog element lives here (inside the container)
```

| Control | Behaviour |
|---|---|
| Search input | `input` event debounced by `search.debounceMs` (default 130 ms) → state `q` (trimmed, max 80 characters). Native clear button. Always visibly labelled. Available only once the index is ready, which is before first render (7.1) |
| Category select | One native `<select>`: "All categories"; per top-level category with children an `<optgroup>` containing `All <Top>` (value = top id) then its children; childless top-levels as plain options; `Other` last when uncategorised products exist. Option text `Name (n)`, `n` = matches for the current search and availability filter **ignoring the category filter**. Zero-count options are `disabled` unless currently selected (AD-43) |
| Availability chips | One toggle button per status present among eligible products. Default all on. The last on-chip cannot be switched off. `aria-pressed`. A pure filter on the supplied status (AD-42) |
| Sort select | `Best match` (only when a query exists), `Name A–Z`, `Price: low to high`, `Price: high to low` (8.7) |

### 5.7 Cards and list (`ui/cards.js`)

- Card = `li.cms-card` containing `a.cms-card__link` wrapping the image box, brand (if `ui.showBrand`), name (clamped to 2 lines in CSS), `showOnCard` attribute values joined by ` · `, optional description (if `ui.showDescriptionOnCard`), price line, availability badge (if `ui.showAvailabilityBadge`).
- The link's `href` is the **current page URL with `cms-product=<id>` added**, built by `core/state.js` so every other query parameter and the fragment are preserved byte for byte (12.2). It is a real link, so opening it in a new tab restores the dialog.
- The image box is a fixed 1:1 box using the padding-ratio technique. Content: `<img>` or the letter-tile placeholder (10.6).
- The availability badge always carries text (`In Stock` / `Few Left` / `Available`), never colour alone.
- **Rendering policy:** only the first `pageSize × pages` matches are in the DOM; `Show more` increases `pages`; any change of query, category, availability or sort resets `pages` to 1.
- **Element cache:** `Map<id, HTMLElement>` reused when a product reappears. Cleared when the snapshot is swapped or the instance destroyed. The list updates by replacing the grid's children from one `DocumentFragment`.
- A plain click is intercepted (`preventDefault`) and opens the dialog; modified clicks (ctrl, meta, shift, middle button) keep the browser's default.

### 5.8 Loading, freshness, update bar, notices and error panels (`ui/banner.js`, `ui/errors.js`)

- **Loading state:** from mount until first render, `div.cms-loading` shows the string `Loading the catalogue…` (`role="status"`). It describes the catalogue, never the shop.
- **Freshness line / stale banner:** rendered from `getFreshness()` output (section 9).
- **Update bar:** `The catalogue has been updated.` plus a `Refresh` button (calls `refresh()`). Shown only when an update check finds a different `datasetVersion` (7.7).
- **Notice area:** `Could not refresh the catalogue.` after a failed refresh. It clears after the next successful refresh.
- **Error panel:** replaces the app area for fatal failures. The message depends on the code (section 13) and always concerns the **catalogue**, never the shop. A `Try again` button calls `refresh()` for retryable failures.
- None of these is a modal.

### 5.9 Product detail dialog (`ui/dialog.js`) **[C]**

- **Implementation:** native `<dialog>` opened with `showModal()` when available; otherwise a fallback `div[role=dialog][aria-modal=true]` with a manual focus trap, `Esc` handling and backdrop click (AD-45). The element lives inside the container.
- **Content:** large image (largest width), name, brand, full description, public attributes (label plus formatted value; undeclared attributes only if `ui.showUndeclaredAttrs`), price (with unit), availability label, the freshness text, and a close button.
- **Accessibility:** `aria-labelledby` → the name heading. On open, focus moves to the heading (`tabindex="-1"`). `Tab` cycles inside. `Esc` and backdrop click close. On close, focus returns to the card link that opened it, or to the grid if that card no longer exists.
- **URL:** opening and closing follow 12.3–12.6. The dialog is addressed by `cms-product=<id>`.
- **Scroll lock:** when `behaviour.lockPageScroll` is true, add `cms-modal-open` to `<html>` on open and remove it on close and in `destroy()`.
- **Interface:** `createDialog(ctx) → { open(product, triggerEl), close(), isOpen(), destroy() }`.

### 5.10 In-memory state model

```
Instance {
  status: "mounting" | "ready" | "refreshing" | "error" | "destroyed",
  options: { configUrl },
  sections: { paths, ui, search, catalogue, behaviour, features },   // immutable after load
  strings,
  snapshot: {                       // ONE consistent dataset; replaced as a whole (P7)
    manifest, taxonomy, dataset, index, freshness: { state, ageHours, lastSyncMs }
  },
  ui: {                             // user-driven state
    q: "", cat: null | categoryId, av: null | Set<status>,
    sort: null | "name" | "price_asc" | "price_desc",     // null = auto (8.7)
    pages: 1, openProductId: null | id
  },
  ctl: { abort: AbortController, listeners: [], timers: [], lastCheckMs, refreshing: Promise|null }
}
```

`ui.q`, `cat`, `av`, `sort` and `openProductId` are mirrored in the URL; `pages` never is (AD-20). The UI reads **only** `instance.snapshot`. A refresh builds a new snapshot object off to the side and replaces the reference in one assignment; no code path holds a mix of old records and a new index (AD-13).

---

## 6. Data architecture and contracts

### 6.1 Principles and file-level conventions

- **Everything under `data/` and `img/` is public.** Treat it as published to the whole internet.
- **Slow versus fast data [C]:** product facts (name, description, brand, category, attributes, image) change rarely and live in **one catalogue file**. Price and availability status change daily and live in **one stock file**. A stock change rewrites one small file and the manifest, not the catalogue.
- **One business, one dataset:** a published dataset is exactly `manifest.json` plus **three** hashed files (taxonomy, catalogue, stock) plus images. There are no shards. The dataset is business-specific: it is the derivative of the CPC for that business, never the CPC itself (1.1).
- **Hashed files:** every file except `manifest.json` carries the first 8 hex characters of the SHA-256 of its exact bytes in its name. Hashed files are immutable.
- **Canonical serialisation (AD-40)**, used by the generator and any future Publisher: UTF-8, no BOM, `JSON.stringify(value)` with no whitespace, object keys in the order of the examples in this document, `catalog.products` sorted by `id` ascending (byte order), `stock.items` keys sorted ascending. `manifest.json` is pretty-printed with 2-space indentation and a trailing newline.
- **Paths are never taken from product data.** Paths come only from configuration (`paths.data`) and the manifest, and must match the strict patterns below. The CMS builds a data URL as `paths.data + <manifest file path>` and an image URL as `images.base + <imageId>_<width>.webp`.
- **Pattern definitions (authoritative):**

| Name | Pattern |
|---|---|
| `id` | `^[A-Za-z0-9_-]{1,64}$` |
| `categoryId` | `^[a-z0-9][a-z0-9-]{0,39}$` |
| `imageId` | `^[0-9a-f]{16}$` |
| `isoTimestamp` | `^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?(Z\|[+-][0-9]{2}:[0-9]{2})$` |
| `originPath` (same-origin directory path) | `^/(?!.*\.\.)([A-Za-z0-9._-]+/)*$` |
| `originFile` (same-origin file path) | `^/(?!.*\.\.)([A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+$` |
| `httpsOrigin` | `^https://[a-z0-9.-]+(:[0-9]{1,5})?$` |
| `httpsBase` | `^https://[a-z0-9.-]+(:[0-9]{1,5})?/(?!.*\.\.)([A-Za-z0-9._-]+/)*$` |
| `taxonomyFile` | `^taxonomy\.[0-9a-f]{8}\.json$` |
| `catalogFile` | `^catalog\.[0-9a-f]{8}\.json$` |
| `stockFile` | `^stock\.[0-9a-f]{8}\.json$` |

`originPath` and `originFile` deliberately reject `//host/…` (a protocol-relative URL would match a naive `^/.*`) and any `..` segment.

### 6.2 Site configuration — `config/site.config.json` **[C]**

**One configuration file with six logically separated sections** (AD-25): `paths`, `ui`, `search`, `catalogue`, `behaviour`, `features`. There are no per-module configuration files. Configuration holds presentation and behaviour only: no product data, no contact details (the shell owns those), no currency (the manifest owns it), no availability labels or banner text (i18n owns them, so the wording is identical on every site, AD-53).

| Section | Responsibility |
|---|---|
| `paths` | Where the data is (and which extra origins may serve images) |
| `ui` | Presentation: business name for accessibility, locale, language, timezone, theme, what a card shows |
| `search` | Search behaviour that is configurable (only input debounce; the ranking is fixed by the architecture) |
| `catalogue` | Catalogue display: page size, default sort, category order |
| `behaviour` | Runtime behaviour: staleness threshold, scroll lock, update-check interval |
| `features` | Feature flags (reserved) |

Adding a module later means adding a section (additive, no version change); existing sections are untouched.

**File: `schemas/site-config.v1.json`**

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:cms-catalogue:site-config.v1",
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "paths"],
  "properties": {
    "schemaVersion": { "const": 1 },
    "paths": {
      "type": "object",
      "additionalProperties": false,
      "required": ["data"],
      "properties": {
        "data": { "type": "string", "pattern": "^/(?!.*\\.\\.)([A-Za-z0-9._-]+/)*$" },
        "imageOrigins": {
          "type": "array",
          "maxItems": 5,
          "uniqueItems": true,
          "items": { "type": "string", "pattern": "^https://[a-z0-9.-]+(:[0-9]{1,5})?$" },
          "default": []
        }
      }
    },
    "ui": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "businessName": { "type": "string", "minLength": 1, "maxLength": 80 },
        "locale": { "type": "string", "pattern": "^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$", "default": "en-IN" },
        "defaultLang": { "type": "string", "pattern": "^[a-z]{2,3}$", "default": "en" },
        "timezone": { "type": "string", "minLength": 1, "maxLength": 64, "default": "Asia/Kolkata" },
        "showBrand": { "type": "boolean", "default": true },
        "showAvailabilityBadge": { "type": "boolean", "default": true },
        "showDescriptionOnCard": { "type": "boolean", "default": false },
        "showUndeclaredAttrs": { "type": "boolean", "default": false },
        "theme": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "primary": { "$ref": "#/$defs/color" },
            "accent": { "$ref": "#/$defs/color" },
            "bg": { "$ref": "#/$defs/color" },
            "surface": { "$ref": "#/$defs/color" },
            "text": { "$ref": "#/$defs/color" },
            "muted": { "$ref": "#/$defs/color" },
            "border": { "$ref": "#/$defs/color" },
            "radius": { "$ref": "#/$defs/length" },
            "gap": { "$ref": "#/$defs/length" },
            "font": { "type": "string", "pattern": "^[A-Za-z0-9 ,'\"_-]{1,200}$" }
          }
        }
      }
    },
    "search": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "debounceMs": { "type": "integer", "minimum": 0, "maximum": 1000, "default": 130 }
      }
    },
    "catalogue": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "pageSize": { "type": "integer", "minimum": 6, "maximum": 96, "default": 24 },
        "defaultSort": { "enum": ["name", "price_asc", "price_desc"], "default": "name" },
        "categoryOrder": {
          "anyOf": [
            { "type": "null" },
            {
              "type": "array",
              "maxItems": 200,
              "uniqueItems": true,
              "items": { "$ref": "urn:cms-catalogue:common.v1#/$defs/categoryId" }
            }
          ],
          "default": null
        }
      }
    },
    "behaviour": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "staleAfterHours": { "type": "number", "minimum": 1, "maximum": 720, "default": 36 },
        "lockPageScroll": { "type": "boolean", "default": true },
        "updateCheckMinutes": { "type": "integer", "minimum": 5, "maximum": 1440, "default": 30 }
      }
    },
    "features": {
      "type": "object",
      "additionalProperties": false,
      "properties": { "whatsappOrder": { "const": false } }
    }
  },
  "$defs": {
    "color": { "type": "string", "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$" },
    "length": { "type": "string", "pattern": "^[0-9]{1,2}(px|rem)$" }
  }
}
```

**Example (valid): `sites/sunrise-kirana/config/site.config.json`**

```json
{
  "schemaVersion": 1,
  "paths": { "data": "/data/", "imageOrigins": [] },
  "ui": {
    "businessName": "Sunrise Kirana",
    "locale": "en-IN",
    "defaultLang": "en",
    "timezone": "Asia/Kolkata",
    "showBrand": true,
    "showAvailabilityBadge": true,
    "theme": {
      "primary": "#1b6e3c", "accent": "#f2a900", "bg": "#ffffff", "surface": "#f6f8f6",
      "text": "#1a1a1a", "muted": "#5b6660", "border": "#d5ddd8", "radius": "10px", "gap": "12px"
    }
  },
  "search": { "debounceMs": 130 },
  "catalogue": { "pageSize": 24, "defaultSort": "name" },
  "behaviour": { "staleAfterHours": 36, "lockPageScroll": true, "updateCheckMinutes": 30 },
  "features": { "whatsappOrder": false }
}
```

#### Mandatory, optional and default behaviour **(AD-26)**

| Key | Required? | Default when absent | When present but invalid |
|---|---|---|---|
| `schemaVersion` | **Mandatory** | none | Fatal `E_CONFIG_INVALID`; an integer other than 1 → fatal `E_SCHEMA_UNSUPPORTED` |
| `paths.data` | **Mandatory** | **none, deliberately** | Fatal `E_CONFIG_INVALID`. The CMS never guesses a dataset location |
| `paths.imageOrigins` | Optional | `[]` (same-origin images only) | Invalid entries dropped (stricter), warning |
| `ui.businessName` | Optional | none (container keeps its own `aria-label`) | Ignored, warning |
| `ui.locale` | Optional | `en-IN` | Default, warning |
| `ui.defaultLang` | Optional | `en` | Default, warning |
| `ui.timezone` | Optional | `Asia/Kolkata` | Default, warning |
| `ui.show*` flags | Optional | `showBrand` true, `showAvailabilityBadge` true, `showDescriptionOnCard` false, `showUndeclaredAttrs` false | Default, warning |
| `ui.theme.*` | Optional | CSS defaults in `cms.css` (11.2) | That value dropped, warning |
| `search.debounceMs` | Optional | 130 | Default, warning |
| `catalogue.pageSize` | Optional | 24 | Default, warning |
| `catalogue.defaultSort` | Optional | `name` | Default, warning |
| `catalogue.categoryOrder` | Optional | `null` (taxonomy order) | `null`, warning |
| `behaviour.staleAfterHours` | Optional | 36 **[C]** | 36, warning |
| `behaviour.lockPageScroll` | Optional | true | true, warning |
| `behaviour.updateCheckMinutes` | Optional | 30 | 30, warning |
| `features.whatsappOrder` | Optional, reserved | false | false, warning |
| Unknown keys / sections | n/a | n/a | Ignored, one warning |

**Rules that follow:**
1. A *mandatory* failure is fatal. The error panel is shown inside the container, the host page and fallback restoration are unaffected, and no dataset is requested.
2. An *optional* failure can only fall back to the defaults above, all of which are presentation or behaviour settings. **No default can redirect the CMS to a different catalogue, stock or image location.** Image locations come only from the manifest, are validated (10.3), and the allow-list default is empty.
3. A configuration that cannot be fetched at all (`E_CONFIG_FETCH`) is fatal for the same reason: there is no safe default for `paths.data`.
4. Configuration failure is reported as a **catalogue** problem (`The catalogue could not be loaded.`). It is never worded as shop closure, and it never triggers the stale banner, which concerns data age only.
5. Configuration is read once per page view. `refresh()` does not re-read it (a changed configuration takes effect on the next page load).

### 6.3 Manifest — `data/manifest.json`

The only mutable data file. Always fetched with revalidation. Everything else is reached through it.

**File: `schemas/common.v1.json`**

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:cms-catalogue:common.v1",
  "$defs": {
    "id": { "type": "string", "pattern": "^[A-Za-z0-9_-]{1,64}$" },
    "categoryId": { "type": "string", "pattern": "^[a-z0-9][a-z0-9-]{0,39}$" },
    "imageId": { "type": "string", "pattern": "^[0-9a-f]{16}$" },
    "isoTimestamp": {
      "type": "string",
      "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,3})?(Z|[+-][0-9]{2}:[0-9]{2})$"
    },
    "shortString": { "type": "string", "minLength": 1, "maxLength": 200 },
    "longString": { "type": "string", "minLength": 1, "maxLength": 2000 },
    "shortStringMap": {
      "type": "object",
      "minProperties": 1,
      "maxProperties": 8,
      "propertyNames": { "pattern": "^[a-z]{2,3}$" },
      "additionalProperties": { "$ref": "#/$defs/shortString" }
    },
    "longStringMap": {
      "type": "object",
      "minProperties": 1,
      "maxProperties": 8,
      "propertyNames": { "pattern": "^[a-z]{2,3}$" },
      "additionalProperties": { "$ref": "#/$defs/longString" }
    },
    "shortText": { "oneOf": [{ "$ref": "#/$defs/shortString" }, { "$ref": "#/$defs/shortStringMap" }] },
    "longText": { "oneOf": [{ "$ref": "#/$defs/longString" }, { "$ref": "#/$defs/longStringMap" }] }
  }
}
```

**File: `schemas/manifest.v1.json`**

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:cms-catalogue:manifest.v1",
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "datasetVersion", "business", "lastSyncAt", "publishedAt", "currency", "images", "files"],
  "properties": {
    "schemaVersion": { "const": 1 },
    "datasetVersion": { "type": "integer", "minimum": 1 },
    "business": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id"],
      "properties": { "id": { "type": "string", "pattern": "^[a-z0-9_-]{1,64}$" } }
    },
    "lastSyncAt": { "$ref": "urn:cms-catalogue:common.v1#/$defs/isoTimestamp" },
    "publishedAt": { "$ref": "urn:cms-catalogue:common.v1#/$defs/isoTimestamp" },
    "currency": { "type": "string", "pattern": "^[A-Z]{3}$" },
    "images": {
      "type": "object",
      "additionalProperties": false,
      "required": ["base", "ext", "widths"],
      "properties": {
        "base": {
          "oneOf": [
            { "type": "string", "pattern": "^/(?!.*\\.\\.)([A-Za-z0-9._-]+/)*$" },
            { "type": "string", "pattern": "^https://[a-z0-9.-]+(:[0-9]{1,5})?/(?!.*\\.\\.)([A-Za-z0-9._-]+/)*$" }
          ]
        },
        "ext": { "const": "webp" },
        "widths": {
          "type": "array",
          "minItems": 1,
          "maxItems": 6,
          "uniqueItems": true,
          "items": { "type": "integer", "minimum": 16, "maximum": 4096 }
        }
      }
    },
    "files": {
      "type": "object",
      "additionalProperties": false,
      "required": ["taxonomy", "catalog", "stock"],
      "properties": {
        "taxonomy": {
          "type": "object",
          "additionalProperties": false,
          "required": ["path"],
          "properties": { "path": { "type": "string", "pattern": "^taxonomy\\.[0-9a-f]{8}\\.json$" } }
        },
        "catalog": {
          "type": "object",
          "additionalProperties": false,
          "required": ["path", "count"],
          "properties": {
            "path": { "type": "string", "pattern": "^catalog\\.[0-9a-f]{8}\\.json$" },
            "count": { "type": "integer", "minimum": 0, "maximum": 10000 }
          }
        },
        "stock": {
          "type": "object",
          "additionalProperties": false,
          "required": ["path", "count"],
          "properties": {
            "path": { "type": "string", "pattern": "^stock\\.[0-9a-f]{8}\\.json$" },
            "count": { "type": "integer", "minimum": 0, "maximum": 10000 }
          }
        }
      }
    }
  }
}
```

**Example (valid): `data/manifest.json`**

```json
{
  "schemaVersion": 1,
  "datasetVersion": 1042,
  "business": { "id": "biz_demo_01" },
  "lastSyncAt": "2026-12-10T22:41:07+05:30",
  "publishedAt": "2026-12-10T22:43:55+05:30",
  "currency": "INR",
  "images": { "base": "/img/", "ext": "webp", "widths": [300, 800] },
  "files": {
    "taxonomy": { "path": "taxonomy.3fa91c0d.json" },
    "catalog": { "path": "catalog.c2e8a1f3.json", "count": 6 },
    "stock": { "path": "stock.b71e02aa.json", "count": 5 }
  }
}
```

Field semantics:

| Field | Semantics |
|---|---|
| `schemaVersion` | Contract major version (6.10) |
| `datasetVersion` | Integer ≥ 1. **Increases only when any published data file changes** (taxonomy, catalogue, stock, or `images`). A manifest-only update leaves it unchanged. It is a change counter and **does not by itself guarantee publication snapshot consistency** (6.3.1). **[C]** |
| `business.id` | Opaque id. Informational |
| `lastSyncAt` | Server time of the latest **successfully completed** sync or publication reflected in this dataset (it says when, not whether the set is consistent; 6.3.1). It **advances after every successful sync, even if no product data changed**, and **never advances after a failed or partial operation**. It is the only timestamp the CMS shows (section 9). **[C]** |
| `publishedAt` | Commit time. Informational; never displayed |
| `currency` | ISO 4217 code for price formatting (6.14) |
| `images` | Image resolution parameters (10). `base` is a same-origin directory path in the MVP |
| `files.*.path` | Hashed file name, relative to `paths.data` |
| `files.catalog.count`, `files.stock.count` | Record counts. Checked by the validator (CR-02); the CMS does not trust them for logic |

An empty catalogue is valid: `catalog.count: 0`, `stock.count: 0`.

**`lastSyncAt` versus `datasetVersion` (AD-34), summarised for producers:**

| Event | `datasetVersion` | `lastSyncAt` | Manifest rewritten |
|---|---|---|---|
| Sync succeeded and data changed | +1 | now | yes, plus new hashed files |
| Sync succeeded, nothing changed | unchanged | now | **yes (manifest-only commit)** |
| Sync failed, partial, or publish failed | unchanged | **unchanged** | no |

#### 6.3.1 Publication snapshot consistency **[C]** (AD-57)

Three different things must not be confused. Each answers a different question, and none of them substitutes for another:

| Concept | Question it answers | Mechanism | Owner |
|---|---|---|---|
| `lastSyncAt` | When did the last successful sync or publication happen? | A timestamp in the manifest. Drives freshness only (section 9) | Producer sets it; the CMS displays and classifies it |
| `datasetVersion` | Did the actual data change? | An integer in the manifest that increases only when a published data file changes. Drives the update bar (7.7) | Producer sets it; the CMS compares it |
| **Publication snapshot consistency** | Do all files this manifest references belong to **one validated publication**? | The publication process: stage the complete candidate including its manifest, validate it as a whole, then publish it with the manifest last (below) | **The producer** (CPC server / Publisher in Scope B; `tools/` for the dummy data now) |

**`datasetVersion` alone does not guarantee consistency.** It is a change counter, not an integrity proof: it says nothing about whether the catalogue, stock and taxonomy a manifest names were produced and validated together. Consistency comes from how the producer publishes, not from any single manifest field.

**Publication snapshot.** A *publication snapshot* is the manifest together with the taxonomy, catalogue and stock files and the images it references, all produced from one state of the source data and validated together.

**Producer obligations (future CPC server / Publisher; outside the CMS MVP):**
1. Generate the business-specific catalogue, stock and taxonomy files **as one set**, from one consistent state of the source data.
2. Validate the **complete set** before publication with the same L1 rules (JSON Schemas and every cross-file rule CR-01..CR-13, 6.12), including that every file the manifest will name exists and matches its hash.
3. **Make the manifest available only after the whole snapshot has been validated**, and only together with, or after, the files it names (the three layers of the next subsection). A manifest must never be made available for a snapshot that failed validation.
4. **Never intentionally publish or commit an incomplete or mismatched snapshot.** The publication commit must contain the complete validated snapshot and its manifest. A failed generation, validation or commit leaves the previous manifest, and therefore the previous snapshot, as the published source (`lastSyncAt` and `datasetVersion` unchanged, table above). This is a producer-side obligation about what is committed; it says nothing about when each visitor's browser or cache sees it (next subsection).
5. **Keep the previous snapshot's hashed files in the publication source** (the repository content that is deployed) for at least one publish cycle (7.3), so that a reader holding the older manifest can still resolve a consistent older set rather than a mixture. Retention in the publication source is what the producer controls; it is not by itself a promise about what a deployment or cache serves at any instant.

**Staging, commit construction and deployment visibility are three different things.**

| Layer | What the architecture specifies | What it does **not** claim |
|---|---|---|
| 1. **Producer staging and validation** | The complete snapshot (taxonomy, catalogue, stock, images, manifest) is generated in a staging area and validated as a whole (obligation 2). Nothing is made available until validation passes | Nothing about visitors |
| 2. **Commit construction** | The publication commit contains the **complete validated snapshot and its manifest together** (new hashed files and the new manifest; a manifest-only commit when only `lastSyncAt` changes). The ordering "files first, manifest last" is the rule for publishing the already validated snapshot into the destination (the local generator now, and any future non-git, multi-step publication target); inside one git commit there is no file order | That a commit is visible to visitors all at once |
| 3. **Deployment visibility** | None. Publishing the commit to GitHub Pages, and the propagation of files and cache entries to visitors, are outside the producer's and the CMS's control | **No file-by-file visibility order, deployment atomicity or cache-propagation timing of GitHub Pages is assumed.** A visitor may briefly see the new manifest before a new file, or an old manifest after the new one. Behaviour that depends on this is a **verification item** (15.6), not an established fact |

**The guarantee actually provided** does not depend on deployment order. Every data file is immutable and content-hashed (AD-40), and the manifest names exact hashed paths. A visitor following one manifest therefore receives **exactly the files that manifest references, or the CMS fails safely**:
- The old manifest still names the previous snapshot's files. The producer **keeps them in the publication source for at least one publish cycle** (obligation 5), so every deployment of that period contains them. Whether a particular visitor or cache is served them immediately is **not promised**; if one is missing the 404 path below applies.
- A new manifest seen before one of its files is visible produces a 404; the CMS refetches the manifest (`no-cache`) once and restarts the whole pipeline once with it (7.6, AD-17), still never mixing files from two manifests. If the file is still missing, the initial load fails fatally with the retry panel (7.10), and a refresh fails recoverably and **keeps the previous valid snapshot** (7.7, AD-13).
- A missing image of a new snapshot is a letter-tile fallback, not a failure (10.6).
- The manifest is revalidated on every load (7.3); how long a real deployment can serve a stale manifest, and whether keeping one previous snapshot in the publication source covers it, is a verification item (15.6). The architecture does not promise that GitHub Pages serves every file immediately or atomically.

**CMS consumption (consumer behaviour).** The CMS fetches the manifest and the files it references (7.1), as a unit: all three are required, and any failure is fatal on initial load (7.10). It keeps only the **basic runtime guards** of 6.11: missing files, JSON parse failures and `schemaVersion` mismatches (and the structural checks G-01..G-11). It does **not** implement comprehensive cross-file integrity validation and does **not** duplicate the producer's publication validation. Its tolerant behaviours (first occurrence wins on duplicate ids, stock entries without a product are ignored, unknown categories fall to `__other`) are defensive handling of data that should never occur in a validated publication; they are not validation and are never relied upon to make a bad publication acceptable.

The CMS never reads files from two different manifests into one snapshot: a manifest refetch after a 404 restarts the whole pipeline with the new manifest (7.6), and a refresh replaces manifest, taxonomy, catalogue, stock and index together (7.7).
### 6.4 Taxonomy — `data/taxonomy.<hash>.json`

**File: `schemas/taxonomy.v1.json`**

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:cms-catalogue:taxonomy.v1",
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "categories", "attributeDefs"],
  "properties": {
    "schemaVersion": { "const": 1 },
    "categories": {
      "type": "array",
      "maxItems": 500,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["id", "name", "parent"],
        "properties": {
          "id": { "$ref": "urn:cms-catalogue:common.v1#/$defs/categoryId" },
          "name": { "$ref": "urn:cms-catalogue:common.v1#/$defs/shortText" },
          "parent": {
            "anyOf": [{ "type": "null" }, { "$ref": "urn:cms-catalogue:common.v1#/$defs/categoryId" }]
          },
          "order": { "type": "integer", "minimum": 0, "maximum": 100000 }
        }
      }
    },
    "attributeDefs": {
      "type": "array",
      "maxItems": 100,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["key", "label", "type"],
        "properties": {
          "key": { "type": "string", "pattern": "^[a-z][a-z0-9_]{0,39}$" },
          "label": { "$ref": "urn:cms-catalogue:common.v1#/$defs/shortText" },
          "type": { "enum": ["text", "number", "bool"] },
          "unit": { "type": "string", "minLength": 1, "maxLength": 12 },
          "showOnCard": { "type": "boolean", "default": false }
        }
      }
    }
  }
}
```

**Example (valid): `data/taxonomy.<hash>.json`**

```json
{
  "schemaVersion": 1,
  "categories": [
    { "id": "staples", "name": "Staples", "parent": null, "order": 10 },
    { "id": "snacks", "name": "Snacks", "parent": null, "order": 20 },
    { "id": "biscuits", "name": "Biscuits", "parent": "snacks", "order": 21 },
    { "id": "namkeen", "name": "Namkeen and chips", "parent": "snacks", "order": 22 },
    { "id": "sweets", "name": "Sweets", "parent": null, "order": 30 }
  ],
  "attributeDefs": [
    { "key": "pack_size", "label": "Pack size", "type": "text", "showOnCard": true },
    { "key": "veg", "label": "Vegetarian", "type": "bool" },
    { "key": "shelf_life_days", "label": "Shelf life", "type": "number", "unit": "days" }
  ]
}
```

**Rules and resolution:**

- **Two levels only [C]:** `parent` is `null` (top level) or the id of a **top-level** category. The validator rejects a parent that itself has a parent (CR-07).
- **Runtime tolerance:** a category whose `parent` is unknown, itself, or non-top-level is treated as top level + warn. Duplicate ids: first wins + warn.
- **Display order:** `catalogue.categoryOrder` (top-level ids, if set) → then `order` ascending → then name (collator). Children ordered by `order`, then name.
- **Uncategorised products** (missing or unknown `category`) belong to the pseudo-category `__other` (`OTHER_CATEGORY_ID`), labelled by the i18n string `categoryOther` (`Other`). `__other` cannot collide with real ids because it fails the `categoryId` pattern.
- **Selecting a top-level category includes its children.**
- **Attribute definitions:** `type` controls formatting only (text as is; number + `unit`; bool → Yes/No). Attributes are **display only** in the MVP: no facets, no search. Undeclared attribute keys on a product are hidden unless `showUndeclaredAttrs` (then shown as raw key/value).


### 6.5 Catalogue — `data/catalog.<hash>.json`

One file holds every product the business has listed, **including currently unavailable ones**. Visibility comes from the stock file (6.8), so a stock change never rewrites the catalogue.

**File: `schemas/catalog.v1.json`**

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:cms-catalogue:catalog.v1",
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "products"],
  "properties": {
    "schemaVersion": { "const": 1 },
    "products": {
      "type": "array",
      "maxItems": 10000,
      "items": { "$ref": "#/$defs/product" }
    }
  },
  "$defs": {
    "product": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "name"],
      "properties": {
        "id": { "$ref": "urn:cms-catalogue:common.v1#/$defs/id" },
        "name": { "$ref": "urn:cms-catalogue:common.v1#/$defs/shortText" },
        "brand": { "type": "string", "minLength": 1, "maxLength": 80 },
        "desc": { "$ref": "urn:cms-catalogue:common.v1#/$defs/longText" },
        "category": { "$ref": "urn:cms-catalogue:common.v1#/$defs/categoryId" },
        "family": { "$ref": "urn:cms-catalogue:common.v1#/$defs/id" },
        "attrs": {
          "type": "object",
          "maxProperties": 20,
          "propertyNames": { "pattern": "^[a-z][a-z0-9_]{0,39}$" },
          "additionalProperties": {
            "anyOf": [
              { "type": "string", "minLength": 1, "maxLength": 100 },
              { "type": "number" },
              { "type": "boolean" }
            ]
          }
        },
        "unit": {
          "anyOf": [{ "type": "null" }, { "type": "string", "pattern": "^[a-z]{1,12}$" }]
        },
        "image": {
          "type": "object",
          "additionalProperties": false,
          "required": ["id"],
          "properties": {
            "id": { "$ref": "urn:cms-catalogue:common.v1#/$defs/imageId" },
            "alt": { "$ref": "urn:cms-catalogue:common.v1#/$defs/shortString" }
          }
        }
      }
    }
  }
}
```

**Example (valid): `data/catalog.<hash>.json`** (branded, unbranded, language map, per-kg unit, a product that will be hidden because it has no stock entry)

```json
{
  "schemaVersion": 1,
  "products": [
    {
      "id": "p_0101",
      "name": "Sunbite-G Glucose Biscuits",
      "brand": "Sunbite",
      "desc": "Classic glucose biscuits.",
      "category": "biscuits",
      "family": "fam_sunbite_g",
      "attrs": { "pack_size": "56 g", "veg": true, "shelf_life_days": 180 },
      "image": { "id": "a41f9c07d2b385e6", "alt": "Sunbite-G pack" }
    },
    {
      "id": "p_0102",
      "name": "Sunbite-G Glucose Biscuits",
      "brand": "Sunbite",
      "desc": "Classic glucose biscuits, family size.",
      "category": "biscuits",
      "family": "fam_sunbite_g",
      "attrs": { "pack_size": "250 g", "veg": true },
      "image": { "id": "a41f9c07d2b385e6" }
    },
    {
      "id": "p_0103",
      "name": "Sunbite-G Glucose Biscuits",
      "brand": "Sunbite",
      "category": "biscuits",
      "family": "fam_sunbite_g",
      "attrs": { "pack_size": "800 g" }
    },
    {
      "id": "p_0120",
      "name": "Lena's Salted Chips",
      "brand": "Lena's",
      "category": "namkeen",
      "attrs": { "pack_size": "40 g", "veg": true }
    },
    {
      "id": "p_0301",
      "name": { "en": "Jaggery (loose)", "kn": "ಬೆಲ್ಲ (ಬಿಡಿ)", "hi": "गुड़ (खुला)" },
      "category": "staples",
      "unit": "kg",
      "attrs": { "veg": true }
    },
    {
      "id": "p_0401",
      "name": "Fresh Barfi (made to order)",
      "desc": "Prepared fresh. Ask in the shop for the day's flavours.",
      "category": "sweets",
      "unit": "kg"
    }
  ]
}
```

Rules:

- `id` and `name` are the only required fields. Everything else is optional and its absence renders nothing (no empty labels).
- **Different pack sizes are different products** (own id, price, status, image) linked by `family`. In the MVP `family` is carried but unused (D-13).
- Product count is at most **10,000** (6.15, AD-14).
- **`gtin` is not part of v1** (AD-41). `mrp`, `cost`, `supplier`, `qty`, `reorder`, `tax` and any other internal field are rejected by the schema (`additionalProperties: false`). **[C]**
- All images are **square** (1:1) at every width (AD-37).
- **The catalogue is a single file.** There is no shard field, no shard list and no ordering contract. Product order in the file is `id` ascending by canonical serialisation; the CMS does not depend on it (8.7 sorts explicitly).

### 6.6 Stock data — `data/stock.<hash>.json`

**File: `schemas/stock.v1.json`**

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:cms-catalogue:stock.v1",
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "items"],
  "properties": {
    "schemaVersion": { "const": 1 },
    "items": {
      "type": "object",
      "maxProperties": 10000,
      "propertyNames": { "$ref": "urn:cms-catalogue:common.v1#/$defs/id" },
      "additionalProperties": {
        "type": "object",
        "additionalProperties": false,
        "required": ["price", "a"],
        "properties": {
          "price": { "type": "number", "minimum": 0.01, "maximum": 10000000 },
          "a": { "enum": ["in", "low", "avail"] }
        }
      }
    }
  }
}
```

**Example (valid): `data/stock.<hash>.json`**

```json
{
  "schemaVersion": 1,
  "items": {
    "p_0101": { "price": 5, "a": "in" },
    "p_0102": { "price": 20, "a": "low" },
    "p_0120": { "price": 10, "a": "in" },
    "p_0301": { "price": 62.5, "a": "in" },
    "p_0401": { "price": 450, "a": "avail" }
  }
}
```

Rules:

- `price` is the business's selling price in the manifest `currency`, with **at most two decimal places** (CR-11; representation and formatting in 6.14).
- `a` is the availability status **classified by the POS Worker**. The CMS renders it as supplied.
- **There is no quantity field and none may be added.** **[C]**
- Products with zero quantity, inactive or deleted products, and products whose stock cannot be classified are **absent** from this file.
- In the example, `p_0103` has no stock entry, so it is in the catalogue but **hidden**.

### 6.7 Availability status semantics **[C]**

| Status | Meaning (decided by the POS Worker) | Label | In the stock file? |
|---|---|---|---|
| `in` | Stock-tracked item with sufficient quantity | In Stock | yes |
| `low` | Stock-tracked item with low remaining quantity | Few Left | yes |
| `avail` | Item whose stock is not tracked (non-stocked) | Available | yes |
| zero quantity / inactive / deleted / invalid | Not publishable as available | none | **absent** |

The `in`/`low` threshold belongs to the POS Worker (AD-55). The CMS has no threshold and never sees a quantity. Dummy data supplies statuses directly.

### 6.8 Product visibility (eligibility) rule **[C]** (AD-35)

A product is **eligible** for display, and therefore for the search index, **iff all** of these hold:

1. A catalogue record exists with a valid `id` and a non-empty resolved `name`.
2. A stock entry exists for that `id` with a **valid price** (6.14).
3. The entry's `a` is exactly `in`, `low` or `avail`.

Otherwise the product is hidden and a diagnostic is recorded (`no-stock-entry`, `invalid-price`, `invalid-status`). **A missing or invalid status is never defaulted to available. A zero-stock product cannot appear as available**, because zero-stock products are absent from the stock file by contract. An orphan stock entry (no catalogue record) is ignored with a diagnostic. Hidden products are never indexed, never counted in the category or availability counts, and cannot be opened through `cms-product`.

### 6.9 Identifier semantics

- Product `id`: opaque string matching `id`, unique within the catalogue. The CMS never parses, orders by, or infers meaning from it except as the final sort tie-break (8.7). Dummy ids: `p_0001`, … **[C]**
- A future CPC `product_id` will fill this field. GTIN, internal barcodes and POS references never appear in public data.
- `family`: opaque group id. `category`: an id in the taxonomy. `image.id`: a 16-hex content hash (10.1).
- Duplicates: the pre-publication validator rejects them (CR-04). If one reaches the CMS, the first record wins and later ones are skipped with a diagnostic.

### 6.10 Schema versioning and compatibility

- Every document carries an integer `schemaVersion`. v1 is this document.
- The CMS supports the versions in `SCHEMA_VERSIONS_SUPPORTED` (now `[1]`). When a v2 exists it supports the **current and previous major**. **[C]**
- Configuration or manifest version unsupported → fatal `E_SCHEMA_UNSUPPORTED` (`This catalogue needs an updated version of the page.`).
- A data file whose `schemaVersion` differs from the manifest's is invalid and fails like any invalid data file (fatal at initial load, refresh failure otherwise).
- Additive optional fields keep `schemaVersion: 1`, ship as a revised v1 schema, and the CMS ignores fields it does not know. Anything that removes, renames or re-types a field is a new major.

### 6.11 Validation responsibilities **(AD-05, AD-06, AD-07)**

The MVP **consumes pre-validated JSON**. The architecture distinguishes **pre-publication validation** (proving a dataset conforms to the contract before it is published) from **runtime error handling** (the CMS surviving whatever it fetches).

| Layer | Owner | When | What it does | Ships to browsers? |
|---|---|---|---|---|
| **L1 Pre-publication validation** | `tools/validate.mjs` now; the CPC server / Publisher pipeline in Scope B (reusing the same schemas and rules) | Before the manifest is published; the whole publication snapshot (6.3.1) is validated as one set | Full JSON Schema validation of config, manifest, taxonomy, catalogue and stock; hash-in-filename; every cross-file rule CR-01..CR-13 (6.12); image-file existence. Guarantees that the files a manifest references form one validated publication | **No** |
| **L2 Runtime guards** | `core/guards.js`, `core/config.js` | Every page load | The minimum structural checks listed below. No schema engine, no Ajv, no repair or interpretation of business data | Yes |
| **L3 Runtime error handling** | `core/loader.js`, `app.js`, `ui/*` | Every page load | Malformed JSON, fetch failures, missing files, incompatible `schemaVersion`, refresh failures, rendering failures (sections 7 and 13) | Yes |

**L2 guards (complete list):**

| Guard | Applies to | On failure |
|---|---|---|
| G-01 | Configuration is an object with a supported integer `schemaVersion` and a valid `paths.data` | Fatal `E_CONFIG_INVALID` / `E_SCHEMA_UNSUPPORTED` |
| G-02 | Manifest is an object; supported `schemaVersion`; integer `datasetVersion` ≥ 1; `currency` matches `^[A-Z]{3}$`; the three `files.*.path` values match their file patterns | Fatal `E_MANIFEST_INVALID` / `E_SCHEMA_UNSUPPORTED` |
| G-03 | `lastSyncAt` is **not** guarded; the freshness function classifies missing/invalid values (section 9) | Stale banner with `Last updated: unknown` |
| G-04 | `images` block valid (10.3) | Images disabled for this dataset (placeholders), warning. **Not fatal**: images are presentation, not catalogue completeness |
| G-05 | Taxonomy is an object with `categories` and `attributeDefs` arrays, matching `schemaVersion` | Fatal `E_TAXONOMY_INVALID` |
| G-06 | A category has a valid `id` and resolvable name | That category excluded, warning (its products fall to `__other`) |
| G-07 | Catalogue is an object with a `products` array, matching `schemaVersion` | Fatal `E_CATALOG_INVALID` |
| G-08 | A product has a valid `id` and resolvable non-empty `name` | That product excluded, counted |
| G-09 | Optional product fields have the right type and pattern (`image.id` matches `imageId`, `unit` pattern, `attrs` value types) | That field dropped, warning |
| G-10 | Stock is an object with an `items` object, matching `schemaVersion` | Fatal `E_STOCK_INVALID` |
| G-11 | A stock entry has a valid price (6.14) and a status in `STATUSES` | Entry excluded ⇒ product hidden (6.8) |

Unknown keys are ignored and never read. Fields that must never exist (`qty`, `mrp`, `cost`, …) are never accessed even if present.

**What the CMS deliberately does not do:** implement comprehensive cross-file integrity validation or duplicate the producer's publication validation (6.3.1); in particular it does not check duplicate ids across files beyond the first-wins rule, check that categories referenced by products exist beyond the `__other` fallback, check counts, check hashes, or check image files. Those are L1 responsibilities, enforced by the producer before the manifest is published; the CMS relies on that guarantee and keeps only the guards above.

### 6.12 Cross-file integrity rules (owned by L1, `tools/validate.mjs`)

JSON Schema cannot express these. They are part of the contract. The producer applies them to the **complete publication snapshot before publishing the manifest** (6.3.1); the CMS does not re-check them.

| ID | Rule | Severity |
|---|---|---|
| CR-01 | Every file referenced by the manifest exists, and its 8-hex name hash equals the SHA-256 prefix of its bytes | error |
| CR-02 | `files.catalog.count` and `files.stock.count` equal the actual numbers of products and stock entries | error |
| CR-03 | Every document carries the manifest's `schemaVersion` | error |
| CR-04 | Product `id` is unique within the catalogue (no duplicates) | error |
| CR-05 | The catalogue holds at most 10,000 products | error |
| CR-06 | Every product `category` exists in the taxonomy | error |
| CR-07 | Taxonomy ids are unique; `parent` is `null` or an existing **top-level** category | error |
| CR-08 | Every attribute key used by a product is declared in `attributeDefs` | warning |
| CR-09 | Every stock id exists in the catalogue (no orphan stock records) | error |
| CR-10 | For the same-origin `images.base`, every referenced `image.id` has a file `<id>_<w>.webp` for **every** width in `images.widths` | error |
| CR-11 | Stock prices satisfy the price rule: finite, 0.01 to 10,000,000, at most two decimal places (`Number(p.toFixed(2)) === p`) | error |
| CR-12 | Attribute values match their declared type (`bool` ⇒ boolean, `number` ⇒ number) | warning |
| CR-13 | `lastSyncAt` is a valid calendar timestamp and `publishedAt` is not earlier than `lastSyncAt` | error |

**Division of labour:** invalid references, duplicate ids, orphan stock records, counts, hashes and image files are **L1-only**. At runtime the CMS survives them defensively (first duplicate wins, orphans ignored, unknown category → `__other`, missing image → placeholder) but does not report them to users and does not try to repair them.

### 6.13 Forbidden in public data **[C]**

Raw stock quantities; cost, wholesale, supplier; MRP; tax fields; barcodes and GTINs; POS item ids; reorder levels; customer or sales data; internal notes; any HTML; any URL or filesystem path inside product records.

### 6.14 Price representation and formatting **(AD-31, AD-32, AD-33)**

**Representation (preserves the existing public contract):** a JSON **number** written as a decimal literal, in **major currency units** (rupees, not paise), **range 0.01 to 10,000,000, at most two decimal places**, in the currency named by the manifest.

**No arithmetic, no rounding.** The CMS compares and formats prices; it never adds, multiplies or converts them. Two prices with at most two decimals that differ as decimals always differ as doubles and keep their order, so comparison and sorting are exact for valid prices. A price that violates the rule (more than two decimals, out of range, not a finite number) is **invalid**: the product is not eligible (6.8). The CMS never rounds a price to make it valid.

**Formatting:** `Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: n, maximumFractionDigits: 2 })`, where `n` is 0 when the price is a whole number and 2 otherwise (so `5` shows `₹5` and `62.5` shows `₹62.50`). `locale` comes from `ui.locale`, `currency` from the manifest. A per-unit product appends the localised unit text from the string table (`₹62.50 / kg`).
- If the `Intl.NumberFormat` constructor throws (unrecognised currency), the fallback is the manifest currency code followed by a space and the number written with two decimals, or none for whole numbers.
- **Currencies:** the MVP supports currencies with **two minor-unit digits** (the demo sites use INR). Zero- and three-decimal currencies are deferred (D-04).
- **Tax (AD-33):** the price is displayed exactly as published. The CMS adds no tax label and makes no claim about tax inclusion. Whether a published price includes tax is a business and future-Publisher matter (D-06 scope boundary).
- **Test (T-PRICE):** for every integer number of cents from 1 to 1,000,000 and a seeded sample of 2,000 values up to 10,000,000.00, the formatted output's integer and fraction digits (from `formatToParts`) equal the digits computed from integer arithmetic on the cents value. This proves that formatting performs no unintended rounding. The result is to be reported, not assumed.

### 6.15 Supported catalogue size and data size **(AD-14, AD-15)**

- **Supported maximum: 10,000 products per business [C].** No business website is expected to exceed it. It is enforced **before publication** (schema `maxItems`, CR-05) and is the upper size in the performance tests (14). The CMS does not enforce a runtime cap; behaviour beyond 10,000 is unspecified and unsupported.
- **Single file is appropriate at this size** unless the measurements of 14.7 show otherwise. Expected size: a catalogue record is roughly 300–450 B raw, a stock entry 40–50 B, so 10,000 products ≈ 3–4.5 MB catalogue raw and ≈ 0.5 MB stock raw before compression.
- **Architect feasibility probe** (run on the architect's sandbox: desktop-class CPU, Node 22, synthetic repetitive data of about 260 B per record, MiniSearch 7.2.0). These numbers justified the single-file default. They are **not** acceptance results and do **not** represent a low-end phone:

| Products | Catalogue raw / gzip | Stock raw / gzip | `JSON.parse` | Index build (one `addAll`) | Query median / max |
|---|---|---|---|---|---|
| 500 | 0.13 MB / 0.02 MB | 20 KB / 4 KB | 1.1 ms | 10 ms | 0.08 ms / 3.7 ms |
| 5,000 | 1.31 MB / 0.15 MB | 201 KB / 34 KB | 3.0 ms | 34 ms | 0.39 ms / 13.7 ms |
| 10,000 | 2.62 MB / 0.29 MB | 401 KB / 68 KB | 5.9 ms | 64 ms | 0.90 ms / 2.9 ms |

  Synthetic text compresses better than real catalogues, and a phone is several times slower than the probe machine, so the real budgets (14.2) are set with wide headroom and must be verified in Phase 7.
- **Conditions that would justify abandoning the single file** (a documented design-review trigger, not an implemented behaviour): at 10,000 realistic products the gzipped catalogue exceeds 2 MB, or the end-to-end time to first cards exceeds the limit in 14.2 under the 6× CPU and Slow-4G profile (14.3). The contingencies (D-16) would then be reviewed with you; nothing is built speculatively.

---

## 7. Data loading and runtime behaviour

### 7.1 Loading sequence

The nine logical stages are ordered **gates**. Requests inside a stage may overlap; a stage's output is used only after its gate passes. The brief's search lifecycle maps onto stages 5–9.

| # | Stage | Action | Gate (continue when) | On failure (initial load) |
|---|---|---|---|---|
| 1 | Feature check | Test the required features (4.2) | All present | Panel `E_BROWSER_UNSUPPORTED` |
| 2 | Configuration | Fetch `configUrl` and the strings file **in parallel**; `loadConfigSections` | Mandatory keys valid (6.2) | Fatal `E_CONFIG_FETCH` / `E_CONFIG_INVALID` / `E_SCHEMA_UNSUPPORTED`. A strings failure is only `E_STRINGS_FETCH` (degraded) |
| 3 | Manifest | Fetch `manifest.json` with `cache:"no-cache"`; `guardManifest` | Guard G-02 passes | Fatal `E_MANIFEST_FETCH` / `E_MANIFEST_INVALID` |
| 4 | Compatibility | `schemaVersion` in `SCHEMA_VERSIONS_SUPPORTED`; validate `images` block (10.3) | Supported (images failure is not fatal) | Fatal `E_SCHEMA_UNSUPPORTED` |
| 5 | **Data files** | Fetch **catalogue, stock and taxonomy in parallel** (brief steps 1–2) | All three fetched and parsed | Fatal `E_CATALOG_FETCH` / `E_STOCK_FETCH` / `E_TAXONOMY_FETCH` (or `*_INVALID` for malformed JSON) |
| 6 | Guards | `guardTaxonomy`, `guardCatalogue`, `guardStock` | Each returns non-null | Fatal `E_*_INVALID` |
| 7 | Eligibility | `buildDataset`: join catalogue and stock, resolve categories, apply 6.8 (brief step 3) | n/a (never fails; may produce an empty set) | n/a |
| 8 | Search index | `buildIndex` over eligible products, chunked and async (brief step 4, section 8) | Index complete | Fatal `E_INDEX` |
| 9 | Snapshot and render | Assemble the snapshot; render shell, freshness, controls and the first page of cards (brief step 8); dispatch `cms:ready` | Render succeeds | Fatal `E_RENDER` |

```
t0  mount --> [loading state visible]
      +--> [config] [strings]  (parallel)
      +--> [manifest] --> compat check
                 +--> [catalogue] [stock] [taxonomy]  (parallel; ALL required)
                          --> guards --> eligibility --> index (chunked) --> snapshot --> FIRST RENDER
```

**First render requires every stage 2–8 to have succeeded.** There is no progressive rendering: the CMS never renders an incomplete catalogue, so search results and counts are always computed over the complete eligible set (P7). The user sees the loading state until then (7.13).

### 7.2 Fetch behaviour

| Request | Options | Timeout | Retry |
|---|---|---|---|
| `site.config.json` | default cache | 15 s | once |
| `i18n/en.json` | default cache | 15 s | once |
| `manifest.json` | **`cache: "no-cache"`** (revalidated) | 15 s | once |
| `taxonomy.*`, `catalog.*`, `stock.*` | default cache (hashed names are immutable) | 15 s | once |
| images | browser-native `<img>` loading | n/a | none (placeholder on error) |

- Retries apply to network errors, timeouts and HTTP 5xx, after 800 ms. 4xx is not retried (AD-19).
- All requests share the instance `AbortSignal`; `destroy()` aborts them.
- Same-origin only, no credentials, no custom headers.
- The CMS reads each body as text and calls `JSON.parse` itself, so download time and parse time can be measured separately (14.3).
- The CMS requests nothing from any origin except the site origin (and an allow-listed image origin through `<img>` if one is ever configured).

### 7.3 Cache behaviour

| Resource | Naming | Policy |
|---|---|---|
| `manifest.json` | fixed | Revalidated on every load |
| `taxonomy.*`, `catalog.*`, `stock.*` | content-hashed | Immutable; the browser cache may serve them indefinitely |
| `img/*` | content-hashed | Immutable |
| `cms/*` | fixed, vendored | Normal browser caching; version changes arrive with site redeploys |

- No application-level cache (no `localStorage`, IndexedDB or service worker) (D-17). The HTTP cache is sufficient.
- GitHub Pages sets its own `Cache-Control` and it cannot be changed. That the manifest is revalidated as expected is verified on a real deployment (`docs/deploy-check.md`, 15.6).
- **Producer retention requirement:** a Publisher keeps the previous snapshot's hashed files in the publication source for at least one publish cycle, so a tab or cached manifest naming the older snapshot can still resolve a consistent older set (6.3.1); this does not promise immediate or atomic serving. Whether one cycle is enough for the real deployment's cache lifetime is verified in 15.6. The CMS fallback for the remaining race is 7.6.

### 7.4 Why a single catalogue file (replaces shard scheduling)

- One catalogue, one stock and one taxonomy file means one dataset per manifest (consistent because the producer publishes one validated snapshot, 6.3.1), no merge step, no partial states and no per-shard failure handling.
- At the supported maximum of 10,000 products the architect's probe (6.15) found the data small enough in gzip form for this to be the default; Phase 7 verifies it against the 14.2 budgets on a throttled low-end profile. The revisit triggers are in 6.15.
- Shards, search shards, progressive shard loading, background merging and partial search results are **not part of this architecture** (D-02).

### 7.5 Validation boundaries and error propagation

- **Boundary 1, transport** (`loader.js`): HTTP and JSON problems become `Result`.
- **Boundary 2, document** (`guards.js`): file-level guards G-01, G-02, G-05, G-07, G-10 return `null` for an unusable file.
- **Boundary 3, record** (`guards.js`, `dataset.js`): record-level guards exclude records and count them.
- **Boundary 4, render** (`app.js`): per-component `try/catch`. A card that fails to build is skipped and logged; a shell failure is `E_RENDER`.
- Issues are data, not exceptions. Only `app.js` decides which issues become `cms:error` events, notices or panels (5.3, 13).

### 7.6 Re-sync when a data file is gone (stale manifest race)

```
data file fetch -> 404
  +- refetch manifest (no-cache), at most ONCE per pipeline run
       +- datasetVersion differs -> restart the pipeline once with the new manifest
       +- unchanged, or manifest refetch fails -> treat as the file's *_FETCH failure
```

This handles a publication that replaces hashed files between the manifest fetch and the data fetches. It cannot loop. The restart uses the new manifest for **all three** files, so the CMS never combines files from two manifests (6.3.1).

### 7.7 Refresh and update checks (atomic replacement, AD-13)

**Automatic update check:** on `visibilitychange` to visible, if at least `behaviour.updateCheckMinutes` (default 30) have passed since the last check and no refresh is running. It fetches only the manifest (`no-cache`).

| Manifest compared with the current snapshot | Action |
|---|---|
| Same `datasetVersion`, same `lastSyncAt` | Nothing |
| Same `datasetVersion`, **newer** `lastSyncAt` | **Manifest-only update.** Build a new snapshot that **shares** the unchanged dataset and index but carries the new manifest and recomputed freshness; swap; update the freshness line. Silent: no update bar, no data re-fetch, no re-render of the list (9.8) |
| Different `datasetVersion` | Show the update bar. **No automatic swap** |
| Fetch fails or the manifest fails G-02 | Do nothing visible; retry at the next trigger |

**`refresh()`** (public API and the update-bar button):

1. If `destroyed`, resolve `false`. If a refresh is already running, return the in-flight promise.
2. Set `refreshing`. The current UI stays interactive and **keeps using the current snapshot**.
3. Run stages 3–8 into a **new** dataset and a **new, fully built** search index. Nothing visible changes yet.
4. **Success:** assemble the new snapshot `{ manifest, taxonomy, dataset, index, freshness }` and replace `instance.snapshot` in a **single assignment** (this is the swap). Then: clear the card cache; keep `ui` state (query, category, availability, sort) but drop values that no longer exist (unknown category → null; unknown availability status removed); reset `pages` to 1; re-render; if `cms-product` is set and the product is no longer eligible, close the dialog and remove the parameter; hide the update bar and notice; dispatch `cms:ready` with `reason:"refresh"`; resolve `true`.
5. **Failure at any stage:** discard the partial work. `instance.snapshot` is untouched, so the CMS can never hold new records with an old index or the reverse. Show the notice `Could not refresh the catalogue.`, dispatch `cms:error` `E_REFRESH_FAILED` (degraded, `cause` set), resolve `false`.
6. From the `error` state (initial failure), `refresh()` is a retry of the complete initial pipeline.
7. A new snapshot with **zero** eligible products is valid data (an empty catalogue) and is swapped in like any other; a *failed* load never is.

### 7.8 Diagnostics

- Collected as `Issue` objects, capped at 200 per load (counts continue past the cap). Console output is aggregated: one `console.warn` line per `(code, where)` with a count and up to 3 sample ids. No per-product spam for 10,000 products.
- Diagnostics are available to tests through `dataset.diagnostics`. They never reach the UI.

### 7.9 Empty datasets

| Case | Behaviour |
|---|---|
| `catalog.count` 0 / `products: []` | Valid. Empty-catalogue state |
| Products exist but none eligible (no stock entries) | Same state |
| `stock.items` is `{}` | Valid. Same state |
| Filters or search match nothing | Zero-result state (8.9), not the empty-catalogue state |

Empty-catalogue text: `No products are listed in this catalogue right now.` The controls are hidden. The freshness line or banner still shows. Neither text refers to the shop.

### 7.10 What happens when a required file fails (P7)

| Failure | Initial load | Refresh |
|---|---|---|
| Configuration | Fatal: no dataset is requested | not re-read |
| Manifest | Fatal, retry button | Old snapshot kept, notice |
| Catalogue (fetch or invalid) | Fatal, retry button; **no partial catalogue is shown** | Old snapshot kept, notice |
| Stock (fetch or invalid) | Fatal, retry button; without stock there is no price or availability | Old snapshot kept, notice |
| Taxonomy (fetch or invalid) | Fatal, retry button; category filter and category search would be incomplete | Old snapshot kept, notice |
| Search index build | Fatal | Old snapshot kept, notice |
| Strings file | Degraded: built-in strings | n/a |
| Images (any) | Placeholders; never affects completeness | same |

The panel and notice texts concern the catalogue and never the shop (13).

### 7.11 Retention of previously rendered valid data

- Any failure **after** the first successful render leaves the rendered catalogue untouched (refresh failure, update-check failure, image failure).
- A stale `lastSyncAt` changes only the freshness presentation (section 9), never the product list.
- Upstream sync or publication failure is invisible to the browser: the previously published files keep being served (9.9).

### 7.12 Browser lifecycle

- `visibilitychange`: update check (7.7) and freshness re-evaluation.
- A 15-minute interval re-evaluates freshness from the stored `lastSyncAt` and `Date.now()` (so a tab left open across the threshold updates). Cleared on `destroy()`.
- `popstate`: re-apply URL state (12.4).
- Back/forward-cache restores keep DOM and state; no `pageshow` handling in the MVP.
- No `beforeunload`, no storage, no background sync, no notifications.

### 7.13 Loading and failure states the user sees

| Moment | What is shown |
|---|---|
| From mount until first render | `div.cms-loading`: `Loading the catalogue…` (`role="status"`). The host's fallback content is not shown at the same time |
| Still loading after 5 s | The same block adds `This is taking longer than usual.` (informational; it does not change the pipeline) |
| Fatal failure | Error panel in the container (13), with `Try again` where retry makes sense |
| After first render | The complete catalogue. A partial catalogue is never displayed, so no "loading more" state exists |
| Refresh running | No visible change (the old snapshot stays) |
| Refresh failed | Notice `Could not refresh the catalogue.` above the list |

---

## 8. Search, filtering and sorting

### 8.1 Scope **[C]**

| Requirement | Behaviour |
|---|---|
| Search fields | Product name, brand, category (a category's own name **and its parent's name**) |
| Multiple tokens | AND: every query token must match |
| Token matching | A token may match **any** searchable field; different tokens may match different fields |
| Ranking | Product-name matches should receive the strongest relevance preference, followed by brand matches and then category matches. MiniSearch's relevance score determines the final ordering, with deterministic tie-breaking. |
| Prefix matching | Supported (every token is matched as a prefix) |
| Typo correction, fuzzy matching | **Not supported** |
| Transliteration, multilingual search | Not supported (D-05) |
| Description, attribute, pack-size search | Not supported |

### 8.2 Where search runs, and what it must not do

Search runs over **structured product records held in memory**, never over rendered DOM elements. Lifecycle (AD-09..AD-13):

1. Fetch the business catalogue JSON.
2. Fetch the stock JSON and the taxonomy JSON (in parallel with 1).
3. Build the **eligible** product set by joining catalogue and stock (6.8).
4. Build a MiniSearch index from the eligible records only.
5. Queries run against that in-memory index. **No network request is made per keystroke.**
6. A query returns matching product ids; the adapter maps them to the eligible records.
7. Category filtering, availability filtering and sorting are then applied (8.8).
8. The first `pageSize × pages` results are rendered.

The search mechanism must not, and by construction does not: read the DOM; refetch JSON on a keystroke; consult anything beyond the business's published derivative (the CMS never has access to the CPC); return an ineligible product (they are never indexed); or index stock quantities or any private business data (none exist in the data model, and the index document has exactly the three fields of 8.4).

### 8.3 Normalisation and tokenisation

One function, used for the index and for queries (`core/search.js: normalize`):

```
normalize(input):
  s = (input == null) ? "" : String(input)
  s = lowercase(s)
  s = NFC( remove combining marks U+0300..U+036F from NFD(s) )     // folds Latin accents only; Indic marks untouched
  s = remove apostrophes: ' ’ `                                     // "lena's" -> "lenas"
  s = replace runs of [^\p{L}\p{M}\p{N}] with a single space        // "sunbite-g" -> "sunbite g"
  return trim(s)

tokenize(input) = normalize(input).split(" ") without empty tokens
```

- The `\p{…}` literal is safe because baseline B1 supports Unicode property escapes (4.2); MiniSearch's own default tokenizer already requires them.
- Known limitation, accepted: `Sunbite-G` becomes the tokens `sunbite` and `g`; the query `sunbiteg` does not match.
- Indic scripts are kept intact and indexed as-is. They are not transliterated and are not required to match Latin queries.

### 8.4 MiniSearch configuration **(AD-09, AD-10)**

MiniSearch's defaults do **not** satisfy the requirements (default `combineWith` is OR, prefix matching is off, the default tokenizer splits on apostrophes, `processTerm` only lowercases, no field boost). It is therefore configured explicitly:

| Option | Value | Why |
|---|---|---|
| `idField` | `"id"` | Result ids map straight to eligible products |
| `fields` | `["name", "brand", "category"]` | The three searchable fields and nothing else |
| `storeFields` | `[]` | No product data is copied into the index; results carry ids only |
| `tokenize` | `tokenize` of 8.3 | Applies the project normalisation at index **and** query time |
| `processTerm` | identity | Normalisation already happened in `tokenize` |
| `searchOptions.prefix` | `true` | Prefix matching for every token |
| `searchOptions.fuzzy` | `false` | No typo correction |
| `searchOptions.combineWith` | `"AND"` | Every token must match |
| `searchOptions.boost` | `{ name: 3, brand: 2, category: 1 }` | Expresses the relevance preference: name strongest, then brand, then category. A boost is a score weight, not a sort key (8.6) |

**Index document** (one per eligible product): `{ id, name, brand, category }` where `name` is the resolved product name text in `ui.defaultLang`, `brand` is the brand or `""`, and `category` is the category's name followed by its parent's name (so "snacks" finds a product in Biscuits). Nothing else is indexed: no description, attributes, price, status, quantity or image.

**Minimal adapter logic required beyond MiniSearch** (all in `core/search.js`):

| Need | Why MiniSearch alone is insufficient |
|---|---|
| Normalised tokenizer | Defaults split on apostrophes and do not fold accents |
| Query cap: tokens de-duplicated, at most **8** tokens, each truncated to **40** characters | Unbounded queries have unbounded cost |
| Empty-query bypass | MiniSearch returns no results for an empty query; the product requirement is "show everything" |
| Deterministic tie-break: score descending, then name (collator), then `id` ascending | Scores can tie, and nothing in MiniSearch defines a stable tie-break (AD-44). This orders equal scores only; it never re-ranks by field and is not a custom ranking adapter |
| Mapping ids to eligible records | The index stores ids only |
| Duplicate-id safety | MiniSearch **throws** on a duplicate id; `buildDataset` guarantees unique ids before indexing |

The behaviours this configuration is relied upon for were checked against MiniSearch 7.2.0 in the architect's probe (AND across fields; prefix; for otherwise identical documents a name match scored above a brand match and a brand match above a category match; exact above prefix; accent and apostrophe folding; empty and punctuation-only queries return nothing from the library). They are **acceptance tests** (T-SEARCH-*, 14.4); any MiniSearch upgrade must re-pass them. The probe also showed why the boosts must not be read as a strict ordering: with several query tokens, a product matching one token in two fields can outscore a product matching a single token in the name, because MiniSearch sums per-term scores. The architecture accepts this on purpose (8.6).

### 8.5 Building and rebuilding the index **(AD-11, AD-13)**

- **Build:** `buildIndex(products, { chunkSize, signal, yieldFn }) → Promise<SearchIndex>`. The eligible products are added with `addAll` in chunks of `SEARCH.indexChunkSize` (500), yielding to the event loop (`setTimeout(…, 0)`) between chunks so the main thread is not blocked. (MiniSearch's own `addAllAsync` is not used: its default chunk size of 10 would add one timer round-trip per 10 documents.) The build checks `signal.aborted` between chunks.
- **Not rendered until ready:** first render happens after the index is complete (7.1). The search box therefore never exists in a half-built state.
- **Rebuild:** a refresh with a changed `datasetVersion` builds a **complete new index** for the new eligible set while the old one stays active, then swaps both together (7.7). A manifest-only update reuses the existing index. The index is never mutated in place and never updated incrementally.
- **Consistency:** `dataset` and `index` are built from the same eligible array and live in the same snapshot object. The query layer reads both from the same snapshot reference.
- **Failure:** an exception during build becomes `E_INDEX` (fatal initially, `E_REFRESH_FAILED` on refresh).

### 8.6 Querying and ranking

```
search(index, rawQuery) ->
  tokens = tokenize(rawQuery), de-duplicated, first 8, each cut to 40 chars
  if tokens is empty: return null              // "no text filter": caller uses all eligible products
  hits = miniSearch.search(tokens.join(" "))   // AND + prefix + boost, as configured in 8.4
  return hits.map(h -> { id: h.id, score: h.score })      // ordering finalised in query.js (8.7)
```

- A query that normalises to nothing (spaces, punctuation only) behaves exactly like an empty query.
- **Result ranking.** Product-name matches should receive the strongest relevance preference, followed by brand matches and then category matches. MiniSearch's relevance score determines the final ordering, with deterministic tie-breaking. The 3/2/1 field boosts are the only ranking configuration. They bias MiniSearch's score towards name, then brand, then category matches; they do **not** guarantee an absolute lexicographic ordering (all name matches before any brand match), because the score also depends on term frequency, document length, how many query tokens match and whether a token matched exactly or by prefix. The CMS adds no custom ranking, re-scoring or field-priority sort on top of MiniSearch. The only ordering rule it adds is the tie-break: score descending, then name (collator), then `id` ascending.
- **Golden examples (expected behaviour; implemented as T-SEARCH tests):**

| Index (name / brand / category text) | Query | Expected |
|---|---|---|
| three products identical except that the word `zephyr` is in only the name / only the brand / only the category | `zephyr` | all three; relative order name, brand, category (a consequence of the boosts for otherwise identical documents) |
| `Maple Syrup` (brand `Orchid`), `Orchid Jar` (brand `Maple`), `Orchid Jar` (brand `Orchid`, category `Maple Food`) | `maple` | all three; each matches in a different field; order is the MiniSearch score order with the tie-break, recorded for the pinned version |
| the same three | `maple orchid` | all three (AND across tokens and fields); the order is the MiniSearch score order and **may differ** from a name > brand > category reading (the probe ranked the category-`Maple` product first); the test asserts the recorded order and that it is score-descending, and does not assert field priority |
| `Maple Syrup` (brand `Maple`), `Maple Syrup` (brand `Orchid`), `Orchid Jar` (brand `Maple`), plus one product with `maple` in name, brand and category | `maple` | combinations of field matches: the product matching in more fields scores highest; recorded order for the pinned version |
| two products with identical name, brand and category text and different ids | `zeta` | equal scores; the order is name (collator), then `id` ascending, and is identical for every input order |
| `Zephyr Beta` and `Zephyrine Beta` | `zephyr` | the exact-token name first, the prefix name second |
| `Sunbite Chips` and `Sunbite Biscuits`, brand `Sunbite`, category `Snacks` | `chips sun` | only `Sunbite Chips` (AND across fields, any token order) |
| the same | `sun snacks` | both (token matched in brand and category) |
| the same | `sun nothing` | none |
| `Lena's Salted Chips`, brand `Lena's` | `lenas` and `lena's` | match |
| `Café Mix` | `cafe` | match |
| `Sunbite-G Glucose Biscuits` | `sunbite g` | match |
| `Sunbite-G Glucose Biscuits` | `sunbiteg` | none (documented limitation) |
| product in category `Biscuits` whose parent is `Snacks` | `snacks` | match |

### 8.7 Category filter, availability filter, sorting

**Category filter** (state `cat`: `null` = all, a category id, or `__other`): a product passes iff `cat == null`, or `product.categoryId == cat`, or `product.parentId == cat` (a top-level selection includes its children). **Search and category combine with AND**: the category filters the matches; it does not widen or narrow what the text matches. The category select shows `Name (n)` counts computed over matches of query **and** availability filter, ignoring the category filter (AD-43).

**Availability filter** (state `av`: `null` = all, or a non-empty `Set` of statuses; AD-42): a product passes iff `av == null` or `av.has(product.status)`. It filters on the **supplied status only**. Chips exist only for statuses present among eligible products. It combines with search and category by AND.

**Sorting** (state `sort`: `null` = auto):

| `sort` | Query empty | Query non-empty |
|---|---|---|
| `null` (auto) | `catalogue.defaultSort` (default `name`) | `relevance` (score desc, then name, then id) |
| `name` | name A→Z | name A→Z |
| `price_asc` | price low→high | price low→high |
| `price_desc` | price high→low | price high→low |

- Name comparison: `Intl.Collator(locale, { sensitivity: "base", numeric: true })` on the resolved name text; ties → relevance (when a query exists) → `id` ascending. Price comparison is numeric; ties → name → `id`.
- **Sorting never relies on `Array.prototype.sort` stability:** every comparator ends with an `id` tie-break, so results are identical on every engine (AD-44).
- UI: the first sort option reads `Best match` when a query exists and the sort is auto. Choosing it sets `sort = null`. Clearing the query while `sort == null` falls back to `defaultSort`. `sort` is in the URL only when explicitly chosen.

### 8.8 Query pipeline

```
runQuery(snapshot, ui) ->
  1. textHits       = search(snapshot.index, ui.q)             // null = all eligible; cached per (normalised query, snapshot)
  2. afterAvail     = filter by ui.av
  3. counts         = group afterAvail by categoryId and parentId     // for the category select
  4. afterCategory  = filter afterAvail by ui.cat
  5. ordered        = sort per 8.7
  6. extras         = { matchesIgnoringCategory: afterAvail.size, statusesPresent }
  return { ordered, total, counts, extras }
```

Rendering takes the first `pageSize × pages` entries of `ordered`. The result cache is keyed by the snapshot, so a refresh discards it automatically.

### 8.9 Empty queries and unmatched queries

| Situation | Behaviour |
|---|---|
| Empty (or punctuation-only) query | No text filter. All eligible products, ordered per 8.7 |
| Query matches nothing | Zero-result state below |
| No eligible products at all | `No products are listed in this catalogue right now.` (7.9). Controls hidden |
| Matches exist, none in the selected category, and `matchesIgnoringCategory > 0` | `No matches in {Category}. {n} in other categories.` plus a `Search all categories` button (sets `cat = null`) |
| Otherwise zero results | `No products match your search.` plus a `Clear filters` button (clears `q`, `cat`, `av`; keeps `sort`) |

The result count (`{n} product(s)`) is in an `aria-live="polite"` region and updates after each query.

### 8.10 Performance considerations

- Per-keystroke cost is one MiniSearch query plus an O(matches) filter and sort. Expected adequate at 10,000 products; the targets and the method that measures them are in 14.2–14.3.
- Text results are cached per `(normalised query, snapshot)`, so toggling category, availability or sort re-filters without re-searching.
- Only `pageSize × pages` cards are in the DOM. Input is debounced by `search.debounceMs`; a new keystroke supersedes a pending query.
- Index build is chunked (8.5). If the 14.2 index-build budget is missed, the contingencies are D-16, subject to your approval.

## 9. Freshness and stale data **[C]**

### 9.1 Purpose and wording

The freshness model tells customers how old the published stock information is. It says nothing about the shop.

- Banner text, exactly, including the final full stop: **`Stock information may be out of date.`** **[C]**
- It must never say or imply that the shop is closed, unavailable or not operating. **[C]**
- It is shown with the last-update timestamp where appropriate. **[C]**
- No shop-closure detection, holiday schedule or business-hours logic exists in the CMS. **[C]**

### 9.2 Timestamp source

The only displayed and evaluated timestamp is `manifest.lastSyncAt`: the server time of the last successful sync reflected in the published data. It is **not** the page view time, **not** `publishedAt`, **not** an HTTP `Date` header, and **not** the time of the CMS load. The current time (`now`) is used only for the age comparison. **[C]**

### 9.3 Parsing and validation

`parseTimestamp(str) → epochMs | null`:

1. `str` must be a string matching `PATTERN.isoTimestamp` (offset required).
2. Calendar validation is done **explicitly** (not delegated to `Date.parse`): month 1–12; day 1–days-in-month (leap years handled); hour 0–23; minute 0–59; second 0–59 (leap seconds invalid); offset hours 0–23, minutes 0–59.
3. Convert to epoch ms using the parts and the offset. Return it.
4. Anything else → `null`.

### 9.4 Freshness function

```
getFreshness(lastSyncAt, nowMs, thresholdHours):
  threshold = (isFiniteNumber(thresholdHours) and 1 <= thresholdHours <= 720) ? thresholdHours : 36
  if lastSyncAt is null/undefined/"":           return { state: "missing", ageHours: null, lastSyncMs: null }
  ms = parseTimestamp(lastSyncAt)
  if ms == null:                                 return { state: "invalid", ageHours: null, lastSyncMs: null }
  ageMs = nowMs - ms
  if ageMs < -FUTURE_TOLERANCE_MS (5 min):       return { state: "future",  ageHours: null, lastSyncMs: ms }
  ageMs = max(ageMs, 0)
  if ageMs > threshold * 3600000:                return { state: "stale",   ageHours: ageMs/3600000, lastSyncMs: ms }
  return                                          { state: "fresh",   ageHours: ageMs/3600000, lastSyncMs: ms }
```

`nowMs` is **injected** by the caller (`Date.now()` in production, fixed values in tests). The comparison is **strictly greater than** the threshold.

### 9.5 Presentation by state

| State | Condition | UI |
|---|---|---|
| `fresh` | age ≤ threshold (including exactly equal) | Line only: `Last updated: {timestamp}` |
| `stale` | age > threshold | Banner: `Stock information may be out of date.` + line `Last updated: {timestamp}` |
| `missing` | `lastSyncAt` absent | Banner (same sentence) + line `Last updated: unknown` |
| `invalid` | present but unparseable | Banner (same sentence) + line `Last updated: unknown` |
| `future` | `lastSyncAt` > now + 5 min | Line only with the timestamp. No banner (age cannot be judged) |

- `{timestamp}` = `Intl.DateTimeFormat(locale, { timeZone, day:"numeric", month:"short", year:"numeric", hour:"numeric", minute:"2-digit" })` of `lastSyncMs`, e.g. `10 Dec 2026, 10:41 pm` for `en-IN` / `Asia/Kolkata`. Exact punctuation/case varies by ICU version; tests assert on `formatToParts()` components.
- The banner is an inline block above the product list (`role="status"`). The product list is **fully visible** in every state. **[C]**
- The banner sentence and the `Last updated:` label come from `i18n/en.json` (`staleBanner`, `lastUpdated`, `lastUpdatedUnknown`). The banner is **not** overridable from site config (AD-53) so every site shows identical wording.

### 9.6 Threshold

36 hours by default **[C]**, key `behaviour.staleAfterHours` (per-site override allowed), valid range 1–720. Invalid → 36 with a configuration warning (6.2).

### 9.7 Deterministic examples (`lastSyncAt = 2026-12-10T22:41:07+05:30`, threshold 36)

| `now` (IST) | Age | State | UI |
|---|---|---|---|
| 2026-12-10T22:38:07 | −3 min | `fresh` (age clamped to 0) | line |
| 2026-12-11T10:41:07 | 12 h | `fresh` | line `Last updated: 10 Dec 2026, 10:41 pm` |
| 2026-12-12T10:41:07 | **exactly 36 h** | `fresh` | line |
| 2026-12-12T10:41:08 | 36 h + 1 s | `stale` | banner + line |
| 2026-12-14T09:00:00 | ≈ 82 h | `stale` | banner + line `Last updated: 10 Dec 2026, 10:41 pm` |
| 2026-12-10T22:30:00 | −11 min 7 s | `future` | line, no banner |

| `lastSyncAt` value | State |
|---|---|
| (absent) | `missing` |
| `"10/12/2026"` | `invalid` |
| `"2026-02-30T10:00:00+05:30"` | `invalid` (calendar check) |
| `"2026-12-10T22:41:07"` (no offset) | `invalid` |

### 9.8 Manifest-only updates

A publish that changes only the manifest increases `lastSyncAt` and leaves `datasetVersion` unchanged. The CMS must: update the displayed timestamp and freshness state **without** showing the update bar and **without** re-fetching or re-rendering data. This is the `checkForUpdates` "same datasetVersion, newer `lastSyncAt`" row (7.7).

### 9.9 Failed sync or publication

- A failed sync or publish never advances `lastSyncAt` (producer rule **[C]**) and never changes the files the host serves.
- The browser therefore keeps rendering the last successfully published catalogue and stock with their older timestamp. The banner appears only when that timestamp ages beyond the threshold.
- A CMS-side failed refresh keeps the already rendered data (7.7).

### 9.10 Known behaviour (accepted)

Any skipped nightly sync, for any reason (connectivity, planned closed day, machine off), lets the timestamp age. About 36 hours after the last successful sync the banner appears until the next successful sync. The CMS does not know why and does not try to. **[C]** wording keeps this honest. Client clock errors can show or hide the banner wrongly. **[A]**

### 9.11 Freshness re-evaluation points

At mount, after `refresh()`, after a manifest-only update, on `visibilitychange` to visible, and every 15 minutes while mounted. All use the stored `lastSyncAt` and an injected clock.

---

## 10. Image architecture

### 10.1 Identifier format **[C]**

`image.id`: exactly 16 lowercase hex characters (`^[0-9a-f]{16}$`), the first 16 hex of SHA-256 over the image **source bytes plus the processing-profile version string** (`"|profile:v1"`). A change in encoder or resize settings bumps the profile, producing new ids, so immutable caching can never serve stale pixels.

### 10.2 Directory structure and file naming

```
img/<imageId>_<width>.webp        e.g.  img/a41f9c07d2b385e6_300.webp
                                        img/a41f9c07d2b385e6_800.webp
```

- Flat directory. `<width>` is one of `manifest.images.widths`. Allowed widths in v1: any 1–6 integers between 16 and 4096 (the demo sites use **300** and **800**).
- Every image is **WebP** and **square** (1:1) at every width (AD-37).
- One id → N width files. The same image reused by many products is stored once.
- A replaced image gets a new id; the old files are pruned by the producer after one publish cycle (history retention is a Publisher concern).
- A flat directory is used. Its behaviour with up to 10,000 distinct images (up to 20,000 files at two widths) is checked in Phase 7 (T-IMGDIR, 14.4); sharding by id prefix would be a contract change (D-16).

### 10.3 Image configuration and validation

Manifest `images` object (6.3): `{ base, ext, widths }`.

`validateImagesBase(base, paths.imageOrigins, pageOrigin) → string | null`:

```
if base matches PATTERN.originPath:                     return base          // same-origin directory path
if base matches PATTERN.httpsBase:
     origin = scheme + host(+port) of base, lowercased
     if origin in paths.imageOrigins (exact, lowercase): return base
return null          // invalid or not allow-listed
```

- Invalid base → **no images are resolved** for this dataset; every product shows the placeholder. One `degraded` warning. The catalogue still works.
- **Product records contain no URLs or paths.** Only `image.id` and optional `alt`.
- The allow-list is `paths.imageOrigins` in the site configuration. Its default is empty, so **the MVP delivers images from the site's own origin only** [C]. The https form exists so a later move to external storage needs no contract change (D-03), and so a compromised or mistaken manifest can never redirect image loads to an arbitrary origin.

### 10.4 Resolution

```
resolveImageUrl(imageId, width, imagesCfg /* validated */):
  if imagesCfg.base is null                         -> null
  if !(imageId matches PATTERN.imageId)             -> null
  if width not in imagesCfg.widths (integers)       -> null
  if imagesCfg.ext != "webp"                        -> null
  return imagesCfg.base + imageId + "_" + width + ".webp"

buildImageSources(imageId, imagesCfg, purpose /* "card" | "dialog" */) ->
  widths = sorted ascending copy of imagesCfg.widths
  src    = purpose == "card" ? url(widths[0]) : url(widths[last])
  srcset = widths.map(w -> url(w) + " " + w + "w").join(", ")
  sizes  = purpose == "card" ? "(max-width: 480px) 50vw, 220px" : "(max-width: 600px) 90vw, 480px"
  width/height attributes = the width of `src` (square)
  return null if any url is null
```

Rendered with `loading="lazy" decoding="async"` except the first 4 cards (default eager), always with the reserved square box.

### 10.5 Allowed content

No query strings, fragments, path traversal, data URLs, SVG or foreign origins can arise from product data, because the final URL is built only from a validated base, a validated 16-hex id, an allow-listed integer width and the constant extension.

### 10.6 Fallback behaviour

| Case | Result |
|---|---|
| Product has no `image` | Letter-tile placeholder |
| `image.id` fails validation | Letter-tile placeholder + diagnostic `invalid-image-id` |
| `images.base` invalid / not allow-listed | Placeholder for all + one degraded warning |
| Image request fails (404/network) | On the first `error` event the `<img>` is replaced by the placeholder (once; no retry loop) |
| `alt` missing | Alt text = product name |

**Letter-tile placeholder:** a `span.cms-img-placeholder` inside the same square box showing the first letter of the resolved product name in uppercase (`role="img"`, `aria-label` = `No image available`). It causes **no network request**.

### 10.7 Dummy image generation (tooling)

`tools/lib/images.mjs` (dev only, uses `sharp`): for each demo site generate **12 placeholder images** (flat colour tile from a fixed palette + a large initial/pictogram rendered from an SVG string), at each manifest width, as WebP. `imageId = sha256(svgText + "|profile:v1")[0..16]`. Several products share an image, which exercises content-hash de-duplication. Some products deliberately have no image (seed matrix, 17.1). Deliberately **invalid** image ids exist only in `fixtures/scenarios/`, never in demo-site data, because demo-site data must pass the pre-publication validator.

### 10.8 Future CDN / object-storage migration

1. Upload the same hashed files to the new origin.
2. Add that origin to `paths.imageOrigins` in `config/site.config.json` (one line; deferred, D-03).
3. Publisher changes `manifest.images.base` to the new `https://…/` base.

No change to catalogue or stock data, to the contract, or to CMS code. Content-hashed names are valid at the new location unchanged. Pages-hosted `img/` can be removed after caches expire.

---

## 11. CSS and website isolation

### 11.1 Naming and structure

- Root: the host-provided container carries class **`.cms-root`**. All CMS rules are scoped under it.
- Class names: `cms-<block>` with `__element` and `--modifier` (`cms-card`, `cms-card__img`, `cms-badge--low`).
- Custom properties: prefix **`--cms-`**, declared on `.cms-root` only (never `:root`).
- Dialog, banner, notices and error panels are descendants of the container.

### 11.2 CSS variable API (stable for v1)

| Variable | Purpose | Default in `cms.css` |
|---|---|---|
| `--cms-primary` | Primary accent (buttons, focus ring, links) | `#1b4fa0` |
| `--cms-accent` | Secondary accent | `#d97706` |
| `--cms-bg` | Catalogue background | `#ffffff` |
| `--cms-surface` | Cards, dialog, banner | `#f5f6f8` |
| `--cms-text` | Body text | `#1a1a1a` |
| `--cms-muted` | Secondary text | `#5a6070` |
| `--cms-border` | Borders | `#d3d7de` |
| `--cms-radius` | Corner radius | `8px` |
| `--cms-gap` | Grid/section spacing | `12px` |
| `--cms-font` | Font family | `inherit` |

`ui.theme.*` is validated (colors `#rgb`/`#rrggbb`, lengths `Npx|Nrem`, font family characters) and applied **inline on the container** with `style.setProperty`. Inline values win over `cms.css` defaults; host CSS may set the same variables on `.cms-root` unless the config also sets them. Values that fail validation are dropped (prevents CSS injection from config).

Colour combinations must satisfy contrast ≥ 4.5:1 for text on its background (14.4, `tools/lib/contrast.mjs`).

### 11.3 Prohibited selectors and the lint rule

In `cms/src/styles/cms.css` **every selector** must start with `.cms-root` or `.cms-`. Not allowed: `html`, `body`, `*`, `:root`, bare element selectors, `#id`, attribute-only selectors, `@import`, `@font-face`, `@keyframes` names without the `cms-` prefix.

**One documented exception:** `html.cms-modal-open { overflow: hidden; }`.

`tools/lint-css.mjs` algorithm (no dependency): strip comments; walk top-level and `@media`/`@supports` blocks; for each rule take the selector list, split on top-level commas, trim, and require every selector to match `^(\.cms-root|\.cms-[a-z0-9_-]+|html\.cms-modal-open)` (plus the same prefix after a descendant/child combinator is allowed). Report file, line and selector for each violation; exit non-zero.

### 11.4 Defensive baseline inside the container

The CMS cannot control host rules written against bare elements, so it defends its own subtree with higher specificity (`.cms-root .cms-x`, specificity 0,2,0 vs a host `button` at 0,0,1). For every element type the CMS creates (`a, button, input, select, label, img, ul, li, h2, h3, p, div, span, article, dialog`) the stylesheet explicitly sets the properties hosts commonly override: `margin`, `padding`, `border`, `border-radius`, `background`, `color`, `font-size`, `font-weight`, `line-height`, `text-transform`, `letter-spacing`, `text-indent`, `text-decoration`, `list-style`, `box-sizing: border-box`, `max-width`, `filter`, `opacity`, and `width`/`height` for controls and images. Font **family** is deliberately inherited through `--cms-font: inherit` so the catalogue matches the host's typography.

### 11.5 Interaction with the host

| Direction | Guarantee |
|---|---|
| CMS → host | **Enforced.** CMS CSS cannot match any element outside `.cms-root` (except the `html.cms-modal-open` rule, active only while a dialog is open). CMS JS touches nothing outside the container except the `cms_*` and `cms-product` query parameters (12; never the path, other parameters or any fragment), the `cms-modal-open` class and inline custom properties on the container |
| Host → CMS | **Best effort.** Defensive baseline 11.4 defeats ordinary element/class rules of lower specificity. It does **not** defeat host rules using `!important`, higher specificity (`#id .x`), or rules targeting `.cms-*` classes |

### 11.6 Failure containment

- CSS fails to load: the catalogue is unstyled but functional and readable; host page unaffected.
- JS fails to load or throws: the host page continues (5.2); fallback content or error panel remains inside the container.
- `destroy()` removes everything the CMS added (5.2).

### 11.7 Known limitations of reverse isolation **[C]** (accepted)

Scoped CSS is one-way. Shadow DOM would give two-way isolation but is **deferred** unless the isolation tests show scoped CSS is insufficient (decision threshold: any failing must-isolate property in T-ISO-2 that cannot be fixed with a scoped rule). Residual: host `!important`, host ID-based selectors, host `all: …` rules on ancestors, host rules on `dialog::backdrop`, inherited properties (font family, colour of unstyled text).

### 11.8 Isolation tests using the two demo sites

- `sunrise-kirana`: clean, conventional host CSS; light green theme.
- `shree-stationery`: **deliberately aggressive** host CSS (non-`!important`), including (illustrative, to be created in Phase 4):

```
* { box-sizing: content-box; }
body { font-family: "Comic Sans MS", cursive; line-height: 2; }
a { color: hotpink; text-decoration: underline; }
button { background: #c00; color: #fff; border: 4px dashed yellow; border-radius: 0; padding: 18px; text-transform: uppercase; }
input, select { width: 100%; height: 60px; border: 3px double #000; font-size: 24px; }
img { max-width: 40%; border: 3px solid purple; filter: grayscale(1); }
ul, li { list-style: square; margin: 0 0 0 40px; padding: 0; }
h2, h3 { letter-spacing: 6px; text-transform: uppercase; color: green; }
p { margin: 30px 0; text-indent: 2em; }
label { display: block; font-weight: 900; font-size: 22px; }
div, section, article { border: 1px dotted orange; }
```

| Test | Method | Pass condition |
|---|---|---|
| T-ISO-1 CMS → host | Load the host page twice: with `cms.css` and with that request aborted. Compare `getComputedStyle` of a fixed list of host elements outside the container (header, nav link, footer, h1, p, a, button) for a fixed property list | Identical in both loads |
| T-ISO-2 host → CMS | Render the same dataset on `shree-stationery` and on a neutral baseline page. Compare computed `margin, padding, border-*, border-radius, background-color, text-transform, letter-spacing, text-indent, list-style-type, filter, max-width, box-sizing` on representative CMS elements (search input, select, chip, card, card image, badge, dialog, button) | Identical (inherited `font-family` and text colour exempt) |
| T-ISO-3 cleanup | Mount, open dialog, `destroy()` | `<html>` class list restored; container inline style restored; container children = original fallback; no `cms-*` nodes remain |
| T-ISO-4 CSS lint | `npm run lint:css` | Exit 0 |
| T-ISO-5 host resilience | Abort `cms.js` (route abort) and separately make a module throw | Host page still renders; host nav links work; a host-owned script still runs; fallback or error panel visible in the container only |

---


---

## 12. URL state and browser behaviour

### 12.1 Ownership and parameters **[C]** (AD-20)

The CMS owns **exactly five query-parameter names**. Every other query parameter, the path, and the **entire fragment** belong to the host website and are never changed by the CMS. There is **no fragment-based state** anywhere in the CMS; the earlier `#cms-p=` mechanism is removed.

| State | Parameter | Values | Omitted when |
|---|---|---|---|
| Search text | `cms_q` | trimmed text, max 80 characters | empty |
| Category | `cms_cat` | a category id or `__other` | all categories |
| Availability | `cms_av` | comma list drawn from `in`, `low`, `avail` | all three on |
| Sort | `cms_sort` | `name`, `price_asc`, `price_desc` | auto |
| Open product | `cms-product` | an eligible product `id` | no dialog open |

The product parameter is spelled `cms-product` (hyphen), exactly as decided in the brief; the other four use underscores. The reserved names are this fixed list, not a pattern. Host sites must not use these five names (documented in `docs/integration.md`). `pages` (Show more) is never in the URL (AD-20).

Example: the host URL `/?utm=a%20b#contact` with the dialog open on `p_0101` becomes `/?utm=a%20b&cms-product=p_0101#contact`. The host's `#contact` is untouched, so the host's own anchor behaviour is unaffected.

### 12.2 Reading and writing the URL without disturbing the host (AD-21)

**Reading** (`parseUrlState`): split the raw query string on `&`; a segment is the CMS's iff its name (the part before the first `=`, with `+` read as a space and percent-decoding attempted in `try/catch`) equals one of the five reserved names. The first occurrence of a reserved name wins. Unknown or invalid values are ignored: unknown `cms_cat` (not in the taxonomy and not `__other`) → all; `cms_av` entries not in `STATUSES` dropped, an empty result → all; unknown `cms_sort` → auto; `cms_q` cut to 80 characters; `cms-product` must match the `id` pattern.

**Writing** (`buildUrl`): the new URL is `pathname` (verbatim) + `?` + query + `hash` (verbatim, from `location.hash`):
1. Keep every **non-CMS segment verbatim**, in its original order, with its original encoding (the CMS never re-encodes foreign parameters; it does not round-trip them through `URLSearchParams`).
2. Remove all CMS segments, then append the current CMS segments in the fixed order `cms_q`, `cms_cat`, `cms_av`, `cms_sort`, `cms-product`, values encoded with `encodeURIComponent`, defaults omitted.
3. If nothing remains, write no `?`.

Because the fragment is passed through unchanged, `pushState` and `replaceState` fire no `hashchange` and cause no scroll jump.

### 12.3 History API usage (`historyAction`) (AD-22)

| Change | Call |
|---|---|
| Search text edited (after the debounce) or cleared | `replaceState` passing `history.state` unchanged (no entry per keystroke) |
| Category changed | `pushState` passing `history.state` unchanged |
| Availability chip toggled | `pushState` passing `history.state` unchanged |
| Sort changed | `pushState` passing `history.state` unchanged |
| **Product dialog opened by the user** | `pushState` passing `history.state` unchanged (12.3.1) |
| **Product dialog closed by the user** (close button, `Esc`, backdrop) | `replaceState` passing `history.state` unchanged and removing only `cms-product`, if the URL contains it. **Never `history.back()`** (12.3.1) |
| Invalid CMS values normalised at mount; invalid or ineligible `cms-product` | `replaceState` passing `history.state` unchanged, only if the URL string actually changes |
| `popstate` | no history call; state is re-derived from the URL |
| `refresh()`, update checks | none (except closing a dialog whose product became ineligible: `replaceState` removing `cms-product`, state unchanged) |

#### 12.3.1 History state is host-owned; the CMS never marks entries **[C]** (AD-22, AD-58)

**The problem with an ownership marker.** An earlier revision let the CMS call `history.back()` on close when the current entry carried a CMS marker (with an instance token and the product id). That cannot be made safe. A history entry is only a URL plus a cloned state value; nothing identifies *who* created it. A host that calls `history.pushState(history.state, "", url)` while a dialog is open creates a **new host entry that carries a verbatim copy of the marker, token and product id**, and the URL may still contain the same `cms-product`. Every ownership check passes, `history.back()` undoes the host's navigation, and no extra token, identifier or check can help, because anything the CMS can write into the state, a host that copies the state copies too. The CMS therefore **does not mark history entries, and does not call `history.back()` at all** in the MVP.

**Rule 1: explicit closing never navigates.** Close button, `Esc` and backdrop close the dialog and, if the URL contains `cms-product`, call `replaceState` removing only that parameter (and only if the URL string changes). Browser Back, Forward and any other `popstate` close or open the dialog through the URL-derived state (12.4); the browser performs that navigation, not the CMS. `destroy()` follows the same rule (12.7).

**Rule 2: the CMS never writes to `history.state`.** Every CMS history call passes the **current `history.state` value unchanged** as its first argument: `replaceState(history.state, "", url)` for typing, normalisation, close and `destroy()`; `pushState(history.state, "", url)` for category, availability, sort and dialog open. The CMS adds, removes, merges, copies property by property and replaces **nothing**. Consequences:
- `null`, a plain object with unrelated properties, a string, an array and any other structured-clone-compatible value are all handled identically: the value the browser exposes in `history.state` is passed back as it is. There is no special case per representation, no `null` substitution and no marker-only object.
- A pushed entry carries a copy of the state of the entry the user came from (the same thing a host gets when it does the same). Browsers expose `history.state` as a structured clone, so what is preserved is the value the browser itself already holds; class prototypes, functions and similar are not preserved by the browser regardless of the CMS, and the CMS neither adds nor hides any such loss.
- A host property named `__cmsCatalogueV1`, `cmsDialog` or anything else is never read, interpreted or overwritten. **The CMS reserves no key in `history.state`.** The reserved names in the integration contract (`docs/integration.md`) remain the five query parameters only.
- The CMS never throws out of a history call: a rejected `pushState` or `replaceState` (for example a host-patched `history` object) is caught and ignored; the in-memory state stays correct and the URL simply is not updated.

**Cost accepted (AD-58).** After the user opens a product and closes it with a control or `Esc`, the dialog entry stays in the history with its URL rewritten to the list URL. The next browser Back therefore moves to the previous entry, which shows the same list state; Forward does not reopen a dialog that was closed by a control. Correct host navigation takes priority over this convenience. If the dialog was closed with browser Back instead, the entry still holds `cms-product`, and Forward reopens it through `popstate` (12.4). Re-introducing `history.back()` is deferred (D-18) and would need a technique that can distinguish the exact CMS-created entry from a host copy, or an explicit host integration contract; neither is assumed.

**Host navigation while a dialog is open: the MVP integration contract (AD-59).** `history.pushState()` and `history.replaceState()` dispatch **no `popstate` event**, so the CMS cannot learn that the host changed the URL that way. The MVP deliberately does nothing to detect it:
- The CMS **does not monkey-patch, wrap or replace** `history.pushState`, `history.replaceState` or any other History API method, **does not poll** `location`, and installs **no global history or navigation interception** (no Navigation API, no `hashchange` or `click` capture beyond its own container). Its only history listener is `popstate`.
- The dialog is modal (`showModal()`), so ordinary user clicks cannot reach host navigation while it is open. A host-initiated programmatic push while a dialog is open is therefore an exceptional case.
- If a host pushes a URL **without** `cms-product` while a dialog is open, the CMS is not notified: the dialog stays open, the CMS writes nothing to the history, and a later close by control changes no history entry (the URL has no `cms-product` to remove). The host's navigation is never undone. If the user then presses browser Back to an entry that still names the same product, `popstate` finds the dialog already open for it and nothing changes; a `popstate` to any entry without `cms-product` closes the dialog.
- **Contract for hosts with client-side route changes.** A host that changes route in a way that makes the catalogue disappear or no longer apply (it removes or replaces the container, or navigates to a view without it) **must call `destroy()` on the mounted instance before the route transition**, ideally before its own `pushState`. `destroy()` then closes any open dialog and, only if the current URL contains `cms-product`, removes that one parameter with `replaceState` (12.7); because it runs first, it cleans the entry the user is leaving and cannot disturb the host's new entry. If the host pushes first and calls `destroy()` afterwards, `destroy()` finds no `cms-product` in the new URL and writes nothing; the leftover is only a dialog entry in the older history position, harmless. `destroy()` is idempotent (5.2), so a host may call it defensively.
- Static business sites, the MVP target, navigate by full page loads, which discard the CMS instance; for them no contract applies. Nothing else is required of the host: no registration call, no event, no adapter.

**Host entries created while a dialog is open.** If the host pushes its own entry while a dialog is open, the CMS does nothing to it. If that URL still contains `cms-product`, a later control close removes that one parameter from the **current** entry with `replaceState` and leaves the host's entry, state and other URL parts in place; the host's navigation is never undone. If the host's URL has no `cms-product`, the close writes nothing to the history (see the contract above for URLs pushed without notification).

| Situation | Result |
|---|---|
| Host state contains `cmsDialog`, `__cmsCatalogueV1` or any other property | Never read; passed through unchanged on every call |
| Host state is `null`, a plain object, a string, an array or another cloneable value | Passed through unchanged on every call |
| User opens a product | `pushState(history.state, "", url+cms-product)`; the previous entry is untouched |
| Close button, `Esc` or backdrop | `replaceState(history.state, "", url−cms-product)`; no navigation |
| Host calls `pushState(history.state, …)` while the dialog is open, then the user closes the dialog | Only `cms-product` is removed from the current entry; the host's entry survives; no `back()` |
| Direct link, or reload with a dialog open | The dialog opens from the URL; closing uses `replaceState` |
| Browser Back from the dialog entry | The browser navigates; `popstate` closes the dialog from the URL |
| Browser Forward onto an entry whose URL has `cms-product` | `popstate` opens the dialog |

`popstate` handling derives all state from the URL (12.4); history state is never consulted.

### 12.4 Back and forward behaviour

| Scenario | Result |
|---|---|
| User types a query, presses Back | Returns to the previous discrete state (typing used `replaceState`) |
| User opens a product, presses Back | Dialog closes (`popstate`, URL without `cms-product`); list state unchanged; focus returns to the card link |
| User opens a product, presses `Esc`, backdrop or the close button | Dialog closes through `replaceState` removing `cms-product`; the dialog entry stays in the history with the list URL, so the next Back shows the same list state and Forward does not reopen the dialog (12.3.1, AD-58) |
| User opens a product, presses browser Back, then Forward | Back closes the dialog (`popstate`); Forward reopens it, because that entry still holds `cms-product` |
| Host pushes its own entry (copying `history.state`) while a dialog is open, then the user closes the dialog | If its URL still has `cms-product`, `replaceState` removes that parameter from the current entry only; if not, nothing is written. The host's navigation is not undone either way (AD-59) |
| Host pushes a URL **without** `cms-product` while a dialog is open (no `popstate` fires) | The CMS is not notified and does nothing: the dialog stays open until the user closes it or the host calls `destroy()`; no history is written, nothing undone (12.3.1, AD-59) |
| `popstate` to any entry (CMS, host or foreign state) | URL-derived state only; `history.state` is never read |
| Forward to a state whose `cms-product` is eligible | Dialog opens |
| `popstate` to a state whose `cms-product` is no longer eligible | Dialog stays closed; the parameter is removed with `replaceState` |
| `popstate` caused by the **host's** own navigation (for example a fragment change) | State is re-derived; if the CMS-owned values are unchanged nothing happens |
| Category, availability or sort changed, then Back | Previous value restored, list re-rendered, `pages` reset to 1 |

### 12.5 Direct links to a product dialog

- A URL with `?cms-product=p_0101` (typed, bookmarked, or opened from a card link in a new tab) loads the catalogue normally. After the first render the dialog opens for that product. **No history entry is pushed** (the entry already exists), and closing uses `replaceState` like every other close (12.3.1), returning the URL to the same page without that parameter.
- While loading, the parameter is left in the URL untouched. If initial loading fails fatally the URL is not modified at all.
- Card links are real `<a href>` values containing `cms-product` (5.7), so copying, sharing and opening in a new tab work.

### 12.6 Invalid or nonexistent product identifiers

An identifier that fails the `id` pattern, matches no catalogue record, or matches a record that is **not eligible** (hidden: no stock entry, zero stock, invalid price or status) is treated as "no product": no dialog opens, and **only** the `cms-product` parameter is removed with `replaceState`. No error is shown (a stale link is not a failure), and an ineligible product's existence is not revealed.

### 12.7 Restoration of URL state and behaviour on `destroy()`

- Closing a dialog with a control never navigates (12.3.1): the current entry's URL loses only `cms-product`, keeping its fragment, foreign parameters and host `history.state`. Entries before it are never touched.
- `destroy()` never calls `history.back()`. If a dialog is open it is closed and `cms-product` is removed with `replaceState`, so no URL names a dialog that no longer exists. The other CMS parameters (`cms_q`, `cms_cat`, `cms_av`, `cms_sort`) are **left in place** so a host that remounts the CMS restores the same view. The history entry created by a dialog push, if any, stays (harmless). `destroy()` passes `history.state` unchanged and writes nothing else to it.
- `destroy()` removes its `popstate` listener, so afterwards the CMS neither reads nor writes the URL.
- **Host route transitions:** a host that removes the catalogue in a client-side route change calls `destroy()` before the transition (12.3.1, AD-59). `destroy()` writes only if the current URL contains `cms-product`, so called first it cleans the leaving entry and called afterwards it writes nothing.

### 12.8 Dialog lifecycle and accessibility

**Lifecycle:** `closed → open(product, trigger) → closed`. Open: build content from the eligible product record, call `showModal()` (or the fallback), lock page scroll (if configured), move focus to the heading, update the URL per 12.3. Close: unlock scroll, restore focus to the trigger if still connected, otherwise to the list heading, update the URL per 12.3. Only one dialog exists at a time; a `popstate` to another product swaps its content.

**Accessibility and keyboard:**
- Tab order follows visual order: search → category → availability chips → sort → card links → Show more.
- Every control has a visible, programmatically associated label. Chips are `button` elements with `aria-pressed`. Category and sort are native `<select>` elements.
- Card links: `Enter` opens the dialog. Modified clicks keep the browser default.
- Dialog: focus moves in, `Tab` and `Shift+Tab` cycle inside, `Esc` closes, backdrop click closes, `aria-labelledby` points to the name, focus returns to the trigger.
- Result count and notices are `aria-live="polite"`; the freshness block and loading state are `role="status"`.
- Focus indicators use `:focus` with a 2 px outline in `--cms-primary`. Minimum interactive target about 40 × 40 CSS px.
- No animation is required or used in the MVP.
- Contrast: text at least 4.5:1 for the shipped themes (tested, 14.4).
- **Accessibility fallback (AD-56):** if `showModal` is unavailable the fallback dialog provides the same roles, focus trap, `Esc` and backdrop behaviour; if the CMS fails entirely, the host's fallback content or the error panel is plain text.

---

## 13. Failure modes and recovery

Legend: **Fatal** = error panel inside the container, no catalogue (initial load) or `E_REFRESH_FAILED` with the old snapshot kept (refresh). **Degraded** = the catalogue renders. **Silent** = diagnostics only. "Prior data usable" = whether data already rendered stays on screen. Every user-facing message concerns the **catalogue**, never the shop, and none can be mistaken for the stale banner.

| ID | Failure | Detection | Behaviour | User-facing message | Retry offered | Prior data usable |
|---|---|---|---|---|---|---|
| F-01 | Browser parses the code but lacks a required feature | Feature check, stage 1 | Fatal `E_BROWSER_UNSUPPORTED`; no requests made | `This catalogue needs a newer browser.` | no | n/a |
| F-02 | Browser cannot parse the module graph (below B1 syntax) | Module never runs | Host fallback content stays; host page unaffected; no CMS UI possible | host's fallback text | n/a | n/a |
| F-03 | Second `mountCatalogue` on another container | Instance registry | That container: fatal `E_MULTIPLE_INSTANCES`. First instance unaffected | `This catalogue is already shown on this page.` | no | yes |
| F-04 | Configuration cannot be fetched (network, 404) | Loader | Fatal `E_CONFIG_FETCH`; **no dataset requested** | `The catalogue could not be loaded. Please check your connection and try again.` | yes | n/a |
| F-05 | Configuration malformed JSON, not an object, or a mandatory key (`schemaVersion`, `paths.data`) missing or unsafe | `loadConfigSections` | Fatal `E_CONFIG_INVALID`; **no default location is guessed** | `The catalogue could not be loaded.` | no | n/a |
| F-06 | Configuration `schemaVersion` unsupported | G-01 | Fatal `E_SCHEMA_UNSUPPORTED` (`file: config`) | `This catalogue needs an updated version of the page.` | no | n/a |
| F-07 | Optional configuration key invalid | `loadConfigSections` | Documented default used (6.2); never changes a data or image location | none (console warning) | n/a | n/a |
| F-08 | Manifest cannot be fetched (network, timeout) | Loader | Fatal `E_MANIFEST_FETCH`; at refresh: old snapshot kept | `The catalogue could not be loaded. Please check your connection and try again.` | yes | refresh: yes |
| F-09 | Manifest missing (404) | HTTP 404 | Same as F-08 | same | yes | refresh: yes |
| F-10 | Manifest malformed JSON or fails G-02 | `guardManifest` | Fatal `E_MANIFEST_INVALID` | `The catalogue could not be loaded.` | yes | refresh: yes |
| F-11 | Manifest `schemaVersion` unsupported | Stage 4 | Fatal `E_SCHEMA_UNSUPPORTED` (`file: manifest`) | `This catalogue needs an updated version of the page.` | no | refresh: yes |
| F-12 | Taxonomy missing, unreachable, malformed, or `schemaVersion` mismatch | Stages 5–6 | Fatal `E_TAXONOMY_FETCH` / `E_TAXONOMY_INVALID`. **No partial catalogue** (categories and category search would be incomplete) | `The catalogue could not be loaded. Please check your connection and try again.` (fetch) or `The catalogue could not be loaded.` (invalid) | yes | refresh: yes |
| F-13 | Catalogue missing, unreachable, malformed, or `schemaVersion` mismatch | Stages 5–6 | Fatal `E_CATALOG_FETCH` / `E_CATALOG_INVALID`; no partial catalogue | as F-12 | yes | refresh: yes |
| F-14 | Stock missing, unreachable, malformed, or `schemaVersion` mismatch | Stages 5–6 | Fatal `E_STOCK_FETCH` / `E_STOCK_INVALID`; without stock there is no price or availability | as F-12 | yes | refresh: yes |
| F-15 | A data file returns 404 because the dataset was republished mid-load | HTTP 404 on a data file | Re-sync once (7.6); if unresolved, F-12/13/14 | as F-12 | yes | refresh: yes |
| F-16 | Invalid product records (bad id/name) or duplicate ids inside a valid catalogue | G-08, `buildDataset` | Those records excluded, counted; first duplicate wins; **Silent**. (Pre-publication validation must prevent this: CR-04) | none | n/a | yes |
| F-17 | Invalid stock entries (bad price, bad status) | G-11 | Entry excluded ⇒ product not eligible; **Silent** | none | n/a | yes |
| F-18 | Orphan stock entries; products without stock | `buildDataset` | Ignored / hidden by rule; **Silent** (CR-09 prevents orphans) | none | n/a | yes |
| F-19 | Image file missing or fails to load | `<img>` `error` | Replaced once by the letter-tile placeholder | none | n/a | yes |
| F-20 | Invalid `image.id`, or invalid `images` block in the manifest | G-09, G-04 | Placeholder (that product / all products); one warning | none | n/a | yes |
| F-21 | Empty catalogue (no eligible product) | `eligible.length === 0` | Empty state; controls hidden; freshness still shown | `No products are listed in this catalogue right now.` | no | n/a |
| F-22 | Search index construction fails or is aborted unexpectedly | Stage 8 | Fatal `E_INDEX` (refresh: old snapshot kept) | `The catalogue could not be loaded.` | yes | refresh: yes |
| F-23 | Any refresh failure (F-08..F-15, F-22, F-28) | `refresh()` | Old snapshot **kept intact** (data and index together); `E_REFRESH_FAILED` with `cause` | `Could not refresh the catalogue.` | yes (`refresh()`) | **yes** |
| F-24 | `lastSyncAt` missing, invalid or in the future | `getFreshness` | See 9.5 | banner/line per 9.5 | n/a | yes |
| F-25 | Strings file fails | Loader | Built-in fallback strings; `E_STRINGS_FETCH` (degraded) | fallback text | n/a | n/a |
| F-26 | `cms-product` missing, malformed or ineligible | URL parse (12.6) | Ignored; only that parameter removed | none | n/a | yes |
| F-27 | Render exception in one card | per-card `try/catch` | Card skipped, logged | none | n/a | yes |
| F-28 | Render exception in the shell or list | `try/catch` in `app.js` | Fatal `E_RENDER` (refresh: old snapshot kept) | `Something went wrong while showing the catalogue.` | yes | refresh: yes |
| F-29 | `showModal` unsupported | Feature test | Fallback modal (5.9) | none | n/a | yes |
| F-30 | Host removes or replaces the container while mounted | `isConnected` guards | No throw; listeners removed on `destroy()` | none | n/a | n/a |
| F-31 | Invalid CMS parameters in the URL at load or `popstate` | `parseUrlState` | Ignored/normalised; `replaceState` only if the URL changes | none | n/a | yes |
| F-32 | Client clock wrong | not detectable | Freshness may be wrong (environment assumption, 18.4) | n/a | n/a | yes |
| F-33 | Required data fetched but the eligible set is an incomplete subset because records failed guards | counted in diagnostics | Silent; this is a producer defect that L1 validation must prevent | none | n/a | yes |

Rules:
- **No failure may throw out of `mountCatalogue`.** No failure removes data already rendered. Fatal panels contain no stack traces, URLs or file names.
- Technical detail goes only to the console and to `cms:error` (`code`, `severity`, `phase`, `message`, `cause`).
- **Configuration and data failures are distinct from stock staleness:** configuration or data failure shows an error panel about the catalogue; staleness shows the banner `Stock information may be out of date.` over a fully working catalogue. Neither is ever worded as the shop being closed.
- The host website is preserved in every case: failures stay inside the container and the container's fallback content is restored on `destroy()`.

---

## 14. Performance, testing and acceptance

### 14.1 Datasets (generated by `tools/gen-data.mjs`, deterministic seed, never committed except the seed sets)

| Name | Products | Purpose |
|---|---|---|
| seed | 60 (plus edge cases) | Demo sites, functional tests |
| s500 | 500 | Typical shop |
| s5000 | 5,000 | Required performance size |
| s10000 | 10,000 | **Supported maximum**; required performance size |
| s10001 | 10,001 | Must be **rejected** by the pre-publication validator (CR-05); never served |

The generator must produce **realistic text** for performance sets (varied vocabulary, a description on most records, about 400 B raw per catalogue record), so size and compression measurements are not flattered by repetition (the architect's probe in 6.15 used repetitive data and is therefore optimistic).

### 14.2 Performance targets (**targets, not results; none is claimed to have been achieved**)

Primary profile **P4** = Chromium, mobile viewport, CPU throttled 4×, network "Slow 4G" (latency 150 ms, about 1.6 Mbps down, 750 kbps up), cold cache. **Low-end profile P6** = the same with CPU throttled 6×.

| Metric | s500 | s5000 | s10000 | Notes |
|---|---|---|---|---|
| Catalogue download, gzip | ≤ 60 KB | ≤ 500 KB | ≤ 1.0 MB | Transfer size as served by `serve.mjs` with gzip |
| Stock download, gzip | ≤ 20 KB | ≤ 100 KB | ≤ 150 KB | |
| Catalogue `JSON.parse` | ≤ 30 ms | ≤ 150 ms | ≤ 300 ms | P4 |
| Search-index construction | ≤ 150 ms | ≤ 600 ms | ≤ 1,200 ms | P4; no single task longer than 100 ms (chunked build) |
| Search query latency (one keystroke, after debounce, to updated result list) | ≤ 50 ms | ≤ 100 ms | ≤ 150 ms | P4, median of 20 queries; p95 ≤ 2× |
| Filter and sort latency (category, availability or sort change to updated list) | ≤ 30 ms | ≤ 60 ms | ≤ 100 ms | P4 |
| Initial rendering (first page of cards into the DOM from a ready snapshot) | ≤ 100 ms | ≤ 100 ms | ≤ 100 ms | P4; page size 24 |
| End to end: mount to first cards visible | ≤ 3 s | ≤ 5 s | ≤ 7 s | P4, cold cache |
| Cumulative layout shift | ≈ 0 (≤ 0.01) | same | same | Reserved square image boxes |
| DOM product cards | ≤ ~100 at any time | | | `pageSize × pages` |
| CMS payload (own code + MiniSearch + CSS + strings), gzip | ≤ 60 KB target, 80 KB hard limit | | | MiniSearch 7.2.0 itself is 78,014 B raw, 18,324 B gzip (measured on the package file) |

**Acceptance rule:** a metric passes when the median of 5 runs under P4 is within the target. Under **P6** the same metrics are measured and reported and must be within 1.5× the target. **Real low-end Android device** results (`docs/device-checklist.md`, performed by you) are recorded and compared with P6; they are not a pass/fail gate because the device is unknown, but a result worse than 1.5× P6 triggers the review in 14.5.

### 14.3 Methodology

- Playwright (Chromium) with CDP `Network.emulateNetworkConditions` and `Emulation.setCPUThrottlingRate`; mobile viewport 360 × 640. **Runs: 5 per case; report median and p90.** Nothing is discarded.
- The CMS emits only these `performance.mark` names: `cms:mount-start`, `cms:manifest`, `cms:data-fetched` (all three files downloaded), `cms:parsed` (all JSON parsed), `cms:index-ready`, `cms:first-render`. Intervals between them give download, parse, index and render times.
- **Download size:** the encoded transfer size of each file from CDP `Network.loadingFinished` (`encodedDataLength`), with `tools/serve.mjs` gzip enabled.
- **Search and filter latency:** an in-page benchmark imports `core/search.js`, `core/dataset.js` and `core/query.js` against the generated dataset and times a fixed list of 20 queries (1, 2 and 3 tokens, accent, apostrophe, prefix, and no-match cases) for search, and a fixed list of 12 category, availability and sort changes for filter and sort.
- `tools/serve.mjs` serves files with gzip and cache headers resembling GitHub Pages (600 s cache; manifest revalidated).
- Results go to `docs/perf-results.md` with machine, Chromium and Node versions, throttling settings, raw runs, medians, p90 and the verdict against each target, plus what was **not** measured.

### 14.4 Test plan

| Layer | Runner | Contents (named tests) |
|---|---|---|
| Unit (`tests/unit`) | `node --test` | **T-NORM, T-TOKEN** (normalisation); **T-SEARCH-1..n** (golden queries of 8.6 against the real vendored MiniSearch, with expected orders recorded for the pinned version and reviewed on any upgrade: AND, prefix, queries matching different fields, multi-token queries matching different fields, products combining name, brand and category matches, exact over prefix, accent, apostrophe, hyphen limitation, empty/punctuation-only, 9-token query capped to 8); **T-RANK** (output is score-descending; equal scores are resolved by name then id; shuffled input order gives identical output; no test asserts an absolute name-before-brand-before-category ordering); **T-FRESH-*** (every row of 9.7 with an injected clock, leap year, 30 February, offsets, no-offset string, exactly 36 h, 36 h + 1 s); **T-GUARD-*** (G-01..G-11, each valid and invalid); **T-PRICE** (6.14); **T-IMG-*** (`validateImagesBase`, `resolveImageUrl` with `//evil.com/`, `/../x/`, non-allow-listed https, uppercase hex, wrong width, query strings); **T-URL-*** (parse, build and `historyAction`: foreign parameters kept byte for byte, fragment kept, defaults omitted, order fixed, every row of 12.3; history behaviour of 12.3.1: **T-URL-HIST-1** no code path calls `history.back()` or `forward()` or `go()` (source scan plus a spy in every close scenario); **T-URL-HIST-2** every `pushState` and `replaceState` receives exactly the current `history.state` value, for each of `null`, a plain object with unrelated properties, a string, an array, a Map and a Date, and a state that already contains `__cmsCatalogueV1` or `cmsDialog` (the value is deep-equal before and after and is never mutated); **T-URL-HIST-3** open pushes one entry; close by control replaces and pushes nothing; **T-URL-HIST-4** the CMS writes no key to the state object under any operation (search, category, availability, sort, open, close, `destroy()`); **T-URL-HIST-5** a rejected history call is caught and the CMS keeps working); **T-CONFIG-*** (every key valid, invalid, absent; mandatory failures produce no default location; theme injection dropped); **T-DATASET-*** (eligibility matrix, duplicate ids, category fallback, no quantity field); **T-I18N-***; **T-FORMAT-*** |
| Integration (`tests/integration`) | `node --test` | **T-LOAD-*** (gate order; parallel fetch of the three data files; each of the three failing in turn yields a fatal result and **no catalogue**; strings failure degrades); **T-REFRESH-*** (new index built before swap; each stage failing leaves the old snapshot and old search results identical; success swaps dataset and index together; manifest-only update shares dataset and index); **T-RESYNC** (7.6); **T-VALIDATE-*** (every valid fixture passes; every invalid fixture fails for its intended rule; each of CR-01..CR-13 has a failing fixture; s10001 fails CR-05); **T-GEN-*** (generator output is byte-identical on a second run and passes the validator); **T-VENDOR** (`check-vendor`); **T-DEPS**, **T-MINISEARCH** (15.4); **T-COMPAT** (ES2020 parse, banned-API scan, vendor parse-only); **T-ARCH** (dependency rules of 2.4; no module reads a configuration section it was not given; no `shard` token anywhere in `cms/src`, `schemas`, fixtures or docs except the deferral notes) |
| Browser (`tests/browser`) | Playwright | **T-MOUNT** (mount, destroy, remount); **T-SEARCH-UI** (typing, no network request per keystroke, results follow the order of the unit-tested search function); **T-FILTER / T-SORT**; **T-DIALOG** (open, close, focus, `Esc`, backdrop, fallback path with `showModal` removed); **T-URL-BROWSER** (a host page with `#contact`, `?utm=a%20b` and its own `history.state` properties, including ones named `cmsDialog` and `__cmsCatalogueV1`: open dialog, close by button, `Esc` and backdrop, Back, Forward, Back then Forward reopening, direct link, reload with a dialog open, invalid id, ineligible id, `destroy()`; the host fragment, foreign parameters and host state never change, and a close never changes the history length or position); **T-URL-HOSTPUSH-1..3** (**-1**, the required scenario: the host calls `history.pushState(history.state, "", url)` while a CMS dialog is open, once with the URL still containing `cms-product` and once without; the dialog is then closed by each of button, `Esc` and backdrop; assert that `history.length` and the position are unchanged by the close, that the host's entry is still current, that its state is deep-equal to before, and that the page was not navigated away; **-2** the host pushes a URL **without** `cms-product` while the dialog is open: no `popstate` fires, the dialog stays open, the CMS makes no history call and installs no wrapper (`history.pushState`, `history.replaceState` and `location` access are unpatched and un-polled, checked by identity and a call spy), closing by each control writes nothing and keeps the host's entry current, and a later browser Back to an entry naming the same product leaves the dialog unchanged while a Back to an entry without it closes the dialog; **-3** the host calls `destroy()` before its `pushState`, and separately after it: in the first order the leaving entry loses `cms-product` and the host's new entry is untouched, in the second `destroy()` writes nothing; in both the page is never navigated and `destroy()` is idempotent); **T-LOAD-UI** (loading state; panels per F-04..F-14); **T-FRESH-UI** (Playwright clock for the scenarios of 14.8); **T-IMAGE-FALLBACK**; **T-ISO-1..5** (11.8); **T-A11Y** (keyboard-only run, focus order, focus trap, `aria` attributes, contrast of both themes through `tools/lib/contrast.mjs`); **T-DEPLOY-ROOT** (15.6); **T-LIMIT-10000** (the s10000 dataset loads, searches and renders) ; **T-IMGDIR** (a 10,000-product dataset with distinct images: validator and server handle the flat directory) |
| Performance | Playwright + in-page benchmark | **T-PERF-*** per 14.7 |
| Manual | user | `docs/device-checklist.md`, `docs/deploy-check.md` |

### 14.5 Targets versus results

This document states **targets** only. Measured values live in `docs/perf-results.md`. A missed target is a finding, not a failure to hide: it triggers a design review with you, and the contingencies (D-16: deferring search enablement, a slim search file, a precomputed index, splitting the catalogue) are applied **only with your approval**. Nothing in this architecture asserts that any budget has been met.

### 14.6 Consolidated acceptance criteria (MVP)

| ID | Criterion (each objectively testable) | Test |
|---|---|---|
| AC-01 | `mountCatalogue` renders the catalogue on `sunrise-kirana` and `shree-stationery` with no console errors | T-MOUNT |
| AC-02 | Mounting never rejects or throws in any scenario of `fixtures/scenarios` | T-LOAD, T-MOUNT |
| AC-03 | Only products with a valid record, a valid stock entry with a valid price, and a supported status are shown; zero-stock and invalid products never appear | T-DATASET, T-GUARD |
| AC-04 | No quantity value exists in the data files, DOM, search-index documents or console | T-VALIDATE, T-SEARCH, T-MOUNT |
| AC-05 | Search runs over in-memory records through MiniSearch, never the DOM, with no network request per keystroke; the index document has exactly the fields `id`, `name`, `brand`, `category` | T-SEARCH-UI, T-ARCH |
| AC-06 | Search matches the golden behaviours of 8.6 (AND, prefix, relevance preference for name over brand over category through MiniSearch's score, with no claim of absolute field ordering; queries matching different fields; multi-token queries across fields; combined field matches; exact over prefix; accent and apostrophe folding; empty and unmatched queries; 8-token cap) | T-SEARCH-* |
| AC-07 | Search combined with a category is an AND; the zero-result hint offers `Search all categories` | T-FILTER |
| AC-08 | The availability chips filter on supplied status; chips exist only for present statuses | T-FILTER |
| AC-09 | Search results are ordered by MiniSearch score and sorting is deterministic: equal scores resolve by name, then `id`, for every input order | T-RANK |
| AC-10 | URL state uses only the five reserved parameters; foreign parameters and the host fragment are preserved byte for byte; open, close, Back, Forward, direct link, invalid id and `destroy()` behave per section 12 | T-URL-*, T-URL-BROWSER |
| AC-11 | The banner text equals exactly `Stock information may be out of date.` and appears iff the state is stale, missing or invalid; exactly 36 h shows no banner, 36 h + 1 s shows it | T-FRESH-* |
| AC-12 | No shipped string (`i18n/en.json`, rendered DOM) or fixture implies shop closure (string scan for `closed`, `closure`, `holiday`, `shut`) | T-FRESH-UI, scan |
| AC-13 | A failed refresh at any stage leaves the previous snapshot, search results and rendered list identical (no mixture of old records and new index) | T-REFRESH-* |
| AC-14 | A manifest-only update changes only the timestamp and banner, with no update bar, no data fetch and no list re-render | T-REFRESH-* |
| AC-15 | A `datasetVersion` change shows the update bar; `Refresh` swaps data and index atomically and keeps valid UI state | T-REFRESH-*, T-FRESH-UI |
| AC-16 | Configuration: mandatory failures are fatal and request no dataset; optional failures take the documented defaults; no default can change a data or image location | T-CONFIG-*, T-LOAD-* |
| AC-17 | No shard, progressive-load or partial-result mechanism exists in code, schemas, fixtures or the data contract (deferral and disposition notes in documentation excepted) | T-ARCH |
| AC-18 | If any of catalogue, stock or taxonomy fails on initial load, no catalogue is shown; the failure panel appears | T-LOAD-*, T-LOAD-UI |
| AC-19 | A 10,000-product dataset loads, searches and renders; a 10,001-product dataset is rejected by the validator | T-LIMIT-10000, T-VALIDATE |
| AC-20 | Image URLs are built only from a validated base, a 16-hex id, allow-listed widths and `.webp`; hostile bases and ids are rejected | T-IMG-* |
| AC-21 | A missing, invalid or failed image shows the letter tile with no extra request | T-IMAGE-FALLBACK |
| AC-22 | Prices format per 6.14 without rounding for every tested value; invalid prices make a product ineligible | T-PRICE, T-GUARD |
| AC-23 | CSS lint passes; T-ISO-1..5 pass on both demo sites | T-ISO-* |
| AC-24 | `destroy()` leaves no listeners, timers, DOM nodes, classes or inline styles, and no URL state beyond 12.7 | T-MOUNT, T-URL-BROWSER |
| AC-25 | Every row of section 13 that can be triggered has a test; no failure throws out of the API | T-LOAD-*, T-LOAD-UI |
| AC-26 | All CMS source parses as ES2020 with no banned API; the feature check works with stubbed globals; the manual checklist on the oldest available device is executed and recorded | T-COMPAT, manual |
| AC-27 | `dependencies` equals exactly `{ "minisearch": "<pinned version>" }`; the vendored file is byte-identical to the package file; provenance, licence and hash verify; no CDN or network import; the CMS works with no network beyond the site origin | T-DEPS, T-MINISEARCH |
| AC-28 | Every valid fixture passes the pre-publication validator; every invalid fixture fails for its intended rule | T-VALIDATE-* |
| AC-29 | Root deployment passes the browser suite on two distinct origins; all CMS requests are same-origin and root-relative; the manual GitHub Pages and custom-domain checklist is executed by you and recorded | T-DEPLOY-ROOT, manual |
| AC-30 | Keyboard-only operation of all controls and the dialog; contrast at least 4.5:1 | T-A11Y |
| AC-31 | Performance is measured and reported for 500, 5,000 and 10,000 products against 14.2, including misses | T-PERF-* |
| AC-32 | A third demo site can be added without editing `cms/src` | documented check |
| AC-33 | Each module receives only its configuration section | T-ARCH |
| AC-34 | The gzip size of the CMS payload is reported against the budget | build check |
| AC-35 | History safety (12.3.1): the CMS never calls `history.back()`, `forward()` or `go()`; closing the dialog by control never changes the history position or length; every `pushState`/`replaceState` passes the current `history.state` unchanged for `null`, plain-object, string, array and other cloneable states and for states already containing `__cmsCatalogueV1` or `cmsDialog`; the CMS writes no key to `history.state`; a host `pushState(history.state, …)` while a dialog is open is never undone by a close, and a host push without `cms-product` is neither detected, polled for nor intercepted (the contract of 12.3.1: the host calls `destroy()` before a route transition that removes the catalogue); Back, Forward, `Esc`, backdrop, close button, direct link and reload behave per 12.3–12.5 | T-URL-HIST-*, T-URL-HOSTPUSH-*, T-URL-BROWSER |
| AC-36 | Publication snapshot consistency (6.3.1): the generator stages the complete candidate snapshot, including its manifest, validates the complete snapshot, and only then publishes it to the destination, writing the manifest last; a validation failure publishes nothing and leaves the previous manifest in place; the CMS performs no cross-file validation beyond the guards of 6.11 and never combines files from two manifests (a new manifest seen before one of its files is recovered through the 7.6 restart, or fails safely keeping the previous snapshot on refresh); no document text assumes GitHub Pages visibility order or atomicity; the publication visibility checks of 15.6 are recorded | T-GEN-*, T-VALIDATE-*, T-LOAD-*, T-REFRESH-*, T-ARCH, manual |

### 14.7 Performance test specifications (**T-PERF-***)

| Test | What it measures | Method | Acceptance |
|---|---|---|---|
| T-PERF-SIZE | Catalogue and stock transfer sizes | Load s500, s5000, s10000 through `serve.mjs` with gzip; read `encodedDataLength` | Within 14.2 |
| T-PERF-PARSE | Catalogue `JSON.parse` time | `cms:data-fetched` → `cms:parsed` marks, P4 and P6, 5 runs | Median within 14.2 |
| T-PERF-INDEX | Index construction | `cms:parsed` → `cms:index-ready`, plus the longest single task during the build (Long Tasks via `PerformanceObserver` or CDP trace) | Median within 14.2; longest task ≤ 100 ms |
| T-PERF-SEARCH | Query latency | In-page benchmark (14.3), 20 queries × 5 runs | Median and p95 within 14.2 |
| T-PERF-FILTER | Filter and sort latency | In-page benchmark with 12 changes × 5 runs | Median within 14.2 |
| T-PERF-RENDER | Initial rendering | `cms:index-ready` → `cms:first-render` | Within 14.2 |
| T-PERF-E2E | Mount to first cards | `cms:mount-start` → `cms:first-render`, P4 and P6, cold cache | Within 14.2 (P6 within 1.5×) |
| T-PERF-CLS | Layout shift | `PerformanceObserver` `layout-shift` during load and a search | ≤ 0.01 |
| T-PERF-DOM | DOM size | Count `.cms-card` after scrolling and Show more | ≤ ~100 |
| T-PERF-PAYLOAD | CMS payload | Sum of gzip sizes of `cms/dist` files | Reported against 14.2 |

### 14.8 Fixtures

```
fixtures/contract/valid/     one file per schema, plus boundary values (names at maximum length, price 0.01 and 10000000, 10000 products)
fixtures/contract/invalid/   one file per rule: missing required key, wrong type, bad pattern, extra key, bad enum, bad price, price with 3 decimals,
                             bad id, bad timestamp, one fixture per CR-rule (duplicate id, orphan stock, unknown category, bad hash, wrong count, missing image file, 10001 products, ...)
fixtures/scenarios/          each a small servable site root (for browser and integration tests; some are deliberately INVALID and are never validator inputs)
  fresh/  stale/  exactly-36h/  36h-plus-1min/  timestamp-missing/  timestamp-invalid/  timestamp-future/
  config-missing/  config-no-data-path/  config-bad-json/  config-unsupported-version/  config-optional-invalid/
  manifest-missing/  manifest-bad-json/  manifest-unsupported-version/
  catalog-missing/  catalog-bad-json/  stock-missing/  stock-bad-json/  taxonomy-missing/  taxonomy-bad-json/
  datafile-404-race/  version-change/  manifest-only-update/  empty-catalogue/
  invalid-records/             (invalid ids, duplicate ids, orphan stock, invalid status, invalid price, invalid image id)
  images/                      (invalid base, missing file)
```

Scenario fixtures are generated by `tools/gen-data.mjs --scenario <name>` from the valid seed so hashes stay consistent. Clock-dependent scenarios ship a fixed `lastSyncAt`; the tests inject the clock.

---

## 15. Deployment and reuse

### 15.1 Supported deployment model **[C]** (AD-01, AD-02, AD-03)

- **GitHub Pages User Site.** Each business has a dedicated GitHub account. The username corresponds to the business identity. The site is the repository named `<username>.github.io`, whose root is the site root (`index.html`, `cms/`, `config/`, `data/`, `img/`, `assets/`).
- **The site is served at the root of its domain**, either `https://<username>.github.io/` or the business's custom domain, for example `https://www.<business>.com/` (a `CNAME` file in the repository root; DNS and HTTPS enforcement are operational steps outside the MVP).
- **Not supported:** project sites such as `https://<username>.github.io/<repository>/` (D-01). The architecture neither promises nor tests them.
- The site root contains an empty `.nojekyll` file so GitHub Pages serves the files as they are.
- One repository holds one business. The demo sites are two such roots under `sites/`.

### 15.2 Path resolution rules

| What | How it is resolved | Value in the MVP |
|---|---|---|
| CMS script and stylesheet | Host markup, root-relative | `/cms/cms.js`, `/cms/styles/cms.css` |
| Strings file | `new URL("./i18n/en.json", import.meta.url)` in `cms.js` (same directory as the script, so it follows wherever the script is served) | `/cms/i18n/en.json` |
| Configuration | `configUrl` option, default `/config/site.config.json`, must match the `originFile` pattern | `/config/site.config.json` |
| Data files | `paths.data` (mandatory, `originPath` pattern) + the manifest's relative file name | `/data/…` |
| Images | Manifest `images.base` (`originPath` pattern for same-origin) + `<id>_<width>.webp` | `/img/…` |

- Every URL the CMS fetches is therefore an absolute, root-relative path built from a validated value; none depends on the page's own URL or on `<base>`. This is what keeps resolution consistent and safe.
- **Base-path mechanism:** the only mechanism is that these locations are configurable values (`configUrl`, `paths.data`, manifest `images.base`, host markup paths). No automatic prefixing exists, because project-subpath hosting is not a requirement (D-01). A site that did need a subpath could set all of them with a prefix; that is unsupported and untested.

### 15.3 Build and vendoring

- `npm run build` → `tools/build-cms.mjs`: runs the source lint and CSS lint, copies `cms/src/**` (including `vendor/minisearch/`) into `cms/dist/` unchanged, writes `cms/dist/VERSION` and `cms/dist/FILES.sha256`. No minification, transpiling or concatenation (AD-50).
- `tools/vendor.mjs <site>` copies `cms/dist/` into `sites/<site>/cms/`. `tools/check-vendor.mjs` fails if any site's `cms/` differs from `cms/dist/` by a single byte. Each site pins the CMS version it contains; upgrading is an explicit re-vendor and redeploy.
- **Site integration** (`docs/integration.md`): (1) copy `cms/` into the site root; (2) add `config/site.config.json`; (3) add the data directory and images; (4) add the container, the stylesheet link and the module script of 5.1; (5) add `.nojekyll`; (6) do not use the five reserved URL parameter names (12.1).

### 15.4 MiniSearch distribution, pinning, update and verification **(AD-08)**

**Distribution.** MiniSearch is vendored into the CMS source as `cms/src/vendor/minisearch/minisearch.js`, a **byte-identical copy** of the npm package's `dist/es/index.js` (a single self-contained ES module with one `export { MiniSearch as default }` and no imports). It travels in `cms/dist/` and into every site's `cms/vendor/minisearch/`. `core/search.js` imports it with a relative path. The customer's browser therefore needs no CDN, no package manager and no network access beyond the site's own origin. No source map and no other package file is shipped.

**Pinning.** `package.json` lists `"minisearch": "7.2.0"` under `dependencies` (exact version, no range), and `package-lock.json` is committed. The version in use is MiniSearch **7.2.0**, MIT licensed.

**Provenance.** `tools/vendor-lib.mjs` copies the file and `LICENSE.txt` from `node_modules/minisearch` and writes `PROVENANCE.json`: `{ name, version, source: "npm", file: "dist/es/index.js", sha256, packageIntegrity }` (the integrity string from `package-lock.json`).

**Update procedure** (manual, never automatic): (1) change the exact version in `package.json`; (2) `npm install`; (3) `npm run vendor:lib`; (4) read the upstream changelog; (5) run the full suite, in particular **T-SEARCH-*** (the golden behaviours must still pass) and **T-COMPAT**; (6) rebuild `cms/dist`, re-vendor sites, commit; (7) record the version change in `cms/VERSION` notes.

**Verification (T-MINISEARCH, T-DEPS):**
- the installed package version equals the pinned version;
- the vendored file is byte-identical to the installed package's `dist/es/index.js`, and its SHA-256 equals `PROVENANCE.json`;
- the licence file is present;
- the file parses as ES2020 (`acorn`), contains no `import` statement and no dynamic `import()`, no global or bare `fetch` call, no `XMLHttpRequest`, and no absolute-URL string literal that would be loaded (checked on the syntax tree, not by substring; the library's own `SearchableMap#fetch`, a Map lookup method present in the byte-identical file, is permitted);
- `cms/dist/FILES.sha256` covers the vendored files;
- `package.json` `dependencies` is exactly `{ "minisearch": "<pinned>" }` and every other package is under `devDependencies`.

### 15.5 Local development and adding a third site

`npm run serve -- <siteDir>` runs `tools/serve.mjs` with the site folder served **at `/`**, so root-relative paths behave as in production. To add a third site without touching `cms/src`: copy an existing site folder; edit `config/site.config.json` (name, theme, `paths.data`); generate data with `tools/gen-data.mjs --site <name>`; run `npm run vendor`; run `npm run validate -- <site>` and the parameterised smoke test over `sites/*`.

### 15.6 Deployment verification **(AD-04)**

**Automated (T-DEPLOY-ROOT):** each demo site is served at `/` on two distinct origins (`http://localhost:<port>/` and `http://127.0.0.1:<port>/`), and the browser smoke suite runs on both. The test asserts from the network log that every CMS request is same-origin, root-relative and contains no site-folder prefix, and that no request goes to any other origin.

**Manual (`docs/deploy-check.md`, performed by you):** this environment cannot reach a real GitHub Pages site, so these cannot be done by the build agent. After deploying one demo site as `<username>.github.io` and then attaching a custom domain: the page loads over HTTPS; config, manifest, data and images return 200; the manifest is revalidated on reload (record the observed cache headers); a deliberately stale manifest shows the banner; opening a product adds only `cms-product` and keeps a host `#fragment`; Back and Forward behave per 12.4. Results are recorded in the file. **Publication visibility checks (verification items, not established facts):** (a) publish a new snapshot and poll the manifest and each new hashed file from a clean client, recording whether the manifest can be seen before a new file and for how long an old manifest is still served; (b) confirm that the previous snapshot's files are still served while an old manifest is cached, and that retaining one previous snapshot covers the observed window; (c) with the new manifest deliberately seen before a new file, confirm that the CMS recovers through the 7.6 refetch or fails safely and keeps the previous snapshot on refresh. A deployment-specific surprise (for example caching) is reported to the architect, not worked around in code.

---

## 16. Future compatibility (Scope B boundaries) **[C]** concepts

The MVP delivers only the data **contract** and the pre-publication validator. Nothing below is built now, and nothing below may influence MVP code except through the contract.

| Component | Future role | Contract touchpoints | MVP constraint |
|---|---|---|---|
| POS Worker | Reads the POS, **classifies** availability into `in` / `low` / `avail`, drops zero, deleted and invalid items, sends changes | Produces `a` and `price` per stock entry; owns the low-stock threshold (AD-55, D-08) | The CMS accepts only `a`; it never receives or computes quantities |
| Sync API / CPC | Stores canonical product data and status only; holds the whole multi-business catalogue | A **business-specific derivative** of the CPC becomes this contract's catalogue | The CMS never reads the CPC; no server code now |
| CPC server / Publisher | Produces `config`-independent data files exactly per the contract and publishes them as **one publication snapshot** (6.3.1, AD-57) | Generates catalogue, stock and taxonomy as one set; validates the whole set with the same schemas and L1 cross-file rules (6.11–6.12) before every publish; canonical serialisation and hashing (AD-40); makes the manifest available **only after the full snapshot validated** (staging order, and a single commit carrying snapshot and manifest, 6.3.1); never intentionally publishes or commits an incomplete or mismatched snapshot; keeps the previous snapshot's hashed files in the publication source for one cycle; follows the `lastSyncAt` / `datasetVersion` rules of 6.3 | The generator and validator in `tools/` are the reference implementation |
| GitHub publication | **Commit construction:** one commit containing the complete validated snapshot and its manifest (new hashed files plus the updated manifest, built only after validation passed); a manifest-only commit when only `lastSyncAt` changes; a failed publication changes nothing. **Visibility** of the deployed files to visitors is not assumed atomic or ordered (6.3.1, 15.6) | Retention of the previous dataset's hashed files for one cycle (7.3) | Layout and naming already match |
| External image storage | Move `img/` to object storage or a CDN | Manifest `images.base` plus `paths.imageOrigins` (10.3, 10.8) | Mechanism present, same-origin only in the MVP (D-03) |
| Additional POS systems | Another Worker producing the same files | POS-agnostic contract (no POS concepts in files) | No POS identifiers in schemas |

**Contract evolution:** additive optional fields keep `schemaVersion: 1`; anything else is a new major, supported alongside the previous major for a transition period (6.10). Deferred features that need a contract change (zero-decimal currencies, tax display, kit composition, MRP and unit price, multi-location stock, `gtin`) are in 18.3 and block nothing in the MVP.

---

## 17. Appendices

### 17.1 Seed edge-case matrix (all names fictional)

**Valid-data cases** are in the demo-site datasets and must pass the pre-publication validator. **Scenario-only cases** are deliberately invalid data in `fixtures/scenarios/invalid-records` for runtime-guard tests; they never appear in demo-site data.

| ID | Case | Where | Expected |
|---|---|---|---|
| E-01 | Normal product, price 45, `in` | demo | Shown, In Stock |
| E-02 | `low` status | demo | Shown, Few Left |
| E-03 | `avail` status | demo | Shown, Available |
| E-04 | Zero stock | demo (absent from `stock.items`) | Hidden |
| E-05 | Non-stocked service item without stock entry | demo | Hidden |
| E-06 | Per-kg product (`unit: kg`) | demo | Shown with `/ kg` |
| E-07 | Missing `image` | demo | Letter tile |
| E-08 | Invalid `image.id` (for example `ZZ`) | **scenario-only** | Letter tile; diagnostic |
| E-09 | 100-character product name | demo | Wraps and clamps without layout break |
| E-10 | Prices `12.5`, `0.01`, `10000000`, whole numbers | demo | `₹12.50`, `₹0.01`, `₹10,000,000`, `₹5` |
| E-11 | `name` language map with `kn`, `hi`, `mr` | demo | Default language shown |
| E-12 | Orphan stock entry (no product) | **scenario-only** | Ignored |
| E-13 | Stock entry with invalid `a` (for example `lots`) | **scenario-only** | Entry dropped; product hidden |
| E-14 | Product with **no** `category` | demo | `__other` (labelled Other) |
| E-15 | Two products with near-identical names | demo | Stable order via `id` |
| E-16 | Brand with apostrophe (`Lena's`) | demo | `lenas` and `lena's` both match |
| E-17 | Brand with hyphen (`Sunbite-G`) | demo | `sunbite`, `sunbite g` match; `sunbiteg` does not |
| E-18 | Accented name (`Café Mix`) | demo | `cafe` matches |
| E-19 | Duplicate product id | **scenario-only** | First wins |
| E-20 | Parent-category search (`snacks` finds Biscuits) | demo | Matches |
| E-21 | Price at the maximum | demo | Formatted |
| E-22 | One image shared by five products | demo | One image file |
| E-23 | Category with no eligible products | demo | Hidden from the category select |
| E-24 | Very long brand | demo | Truncated with ellipsis |
| E-25 | Price with three decimals (`19.999`) | **scenario-only** | Not eligible; never rounded |
| E-26 | Product whose category id is not in the taxonomy | **scenario-only** | `__other` |

### 17.2 `i18n/en.json` key list

```
{
  "staleBanner": "Stock information may be out of date.",
  "lastUpdated": "Last updated: {timestamp}",
  "lastUpdatedUnknown": "Last updated: unknown",
  "loading": "Loading the catalogue…",
  "loadingSlow": "This is taking longer than usual.",
  "searchLabel": "Search products",
  "searchPlaceholder": "Search by name, brand or category",
  "categoryLabel": "Category",
  "categoryAll": "All categories",
  "categoryOther": "Other",
  "availabilityLabel": "Availability",
  "availability.in": "In Stock",
  "availability.low": "Few Left",
  "availability.avail": "Available",
  "sortLabel": "Sort by",
  "sortBestMatch": "Best match",
  "sortName": "Name (A–Z)",
  "sortPriceAsc": "Price: low to high",
  "sortPriceDesc": "Price: high to low",
  "resultCount.one": "{n} product",
  "resultCount.other": "{n} products",
  "showMore": "Show more",
  "noResults": "No products match your search.",
  "clearFilters": "Clear filters",
  "noMatchesInCategory": "No matches in {category}. {n} in other categories.",
  "searchAll": "Search all categories",
  "emptyCatalogue": "No products are listed in this catalogue right now.",
  "updateAvailable": "The catalogue has been updated.",
  "refresh": "Refresh",
  "refreshFailed": "Could not refresh the catalogue.",
  "errorLoad": "The catalogue could not be loaded. Please check your connection and try again.",
  "errorGeneric": "The catalogue could not be loaded.",
  "errorSchema": "This catalogue needs an updated version of the page.",
  "errorBrowser": "This catalogue needs a newer browser.",
  "errorMultiple": "This catalogue is already shown on this page.",
  "errorRender": "Something went wrong while showing the catalogue.",
  "tryAgain": "Try again",
  "close": "Close",
  "productDetails": "Product details",
  "noImage": "No image available",
  "pricePerUnit": "{price} / {unit}"
}
```

`BUILTIN_FALLBACK` (compiled into `core/i18n.js`, used only if the file cannot be fetched) holds: `staleBanner`, `lastUpdated`, `lastUpdatedUnknown`, `loading`, `categoryAll`, `availability.*`, `showMore`, `noResults`, `emptyCatalogue`, `errorGeneric`, `tryAgain`, `close`, `pricePerUnit`. The JSON file is the source of truth; a parity test keeps the two equal.

### 17.3 Glossary

| Term | Meaning |
|---|---|
| CMS | The client-side catalogue module (not a server CMS) |
| CPC | Central Product Catalog (future; never read by the CMS) |
| Business derivative | The catalogue, stock and taxonomy of one business, derived from the CPC by the future Publisher |
| Dataset | Manifest + taxonomy + catalogue + stock (the data files of one publication snapshot) |
| Publication snapshot | The manifest plus the hashed files and images it references, produced and validated together by the producer and published manifest-last (6.3.1) |
| Snapshot | The CMS's in-memory dataset, search index and freshness, replaced only as a whole |
| Eligible product | A product that passes the visibility rule (6.8) and is therefore indexed and shown |
| `datasetVersion` | Changes only when published data changes; a change counter, not a consistency guarantee |
| `lastSyncAt` | Server time of the last successful sync or publication; drives freshness only |
| Status (`a`) | `in` / `low` / `avail`; classified upstream |
| L1 / L2 / L3 | Pre-publication validation / runtime guards / runtime error handling (6.11) |
| B1 | The browser baseline (4.2) |
| User Site | GitHub Pages site from a repository named `<username>.github.io`, served at the domain root |
| Gate | A loading stage whose output is used only after it passes |

---

## 18. Architecture Decision Register and Final Architecture Audit

### 18.1 Requirement baseline

All **[C]** items of Architecture v0.4 §11.1 and all decisions of the 2026-12-12 brief are binding and are incorporated above. Nothing in this document reopens them.

### 18.2 Architecture Decision Register

`Approved` = part of this architecture (decided by you in the brief or v0.4, or by the architect in this revision, as the Source column states). Features not in the MVP are in 18.3 as Deferred.

| ID | Decision | Status | Source | Rationale | Section |
|---|---|---|---|---|---|
| AD-01 | GitHub Pages **User Site** (`<username>.github.io`) served at the domain root; custom domain via `CNAME`; root-relative paths | Approved | Brief | Matches the intended deployment model | 15.1 |
| AD-02 | All data, config and image locations are configured absolute paths; no automatic base-path prefixing | Approved | Architect | Consistent and safe resolution without project-subpath complexity | 15.2 |
| AD-03 | Site root carries an empty `.nojekyll` | Approved | Architect | Serve files exactly as published | 15.1 |
| AD-04 | Deployment verified by an automated two-origin root test plus a manual GitHub Pages and custom-domain checklist | Approved | Brief (test requirement), Architect | The build environment cannot reach real Pages | 15.6 |
| AD-05 | MVP consumes pre-validated JSON; runtime applies minimal guards only; no schema engine in the CMS | Approved | Brief | Validation belongs to the producer side | 6.11 |
| AD-06 | The pre-publication validator uses `ajv` as a **development-only** tool; it never ships | Approved (default; see 18.5) | Architect | The contract is JSON Schema; reused by the future Publisher | 4.1, 6.11 |
| AD-07 | Integrity responsibilities split across L1, L2, L3; cross-file rules CR-01..CR-13 are L1-only, run by the producer on the whole publication snapshot before the manifest is published (AD-57) | Approved | Brief, Review (Issue C), Architect | No duplicated validation system at runtime | 6.3.1, 6.11, 6.12 |
| AD-08 | **MiniSearch 7.2.0**: pinned exactly, vendored byte-identically with licence and provenance, the only runtime dependency; no CDN | Approved | Brief (use), Architect (version, mechanism) | Self-contained distribution | 4.1, 15.4 |
| AD-09 | Index fields name, brand, category; boosts 3/2/1; prefix on; fuzzy off; AND. Boosts express a relevance preference, MiniSearch's score decides the order (no absolute field ordering), ties resolved deterministically (AD-44) | Approved | Brief, Review (Issue B) | Preserves approved search requirements without overclaiming; no custom ranking | 8.4, 8.6 |
| AD-10 | Own normalisation and tokenizer (lowercase, accent fold, apostrophes removed, non-word to space) | Approved | Architect | MiniSearch defaults do not meet the requirement | 8.3 |
| AD-11 | Chunked, asynchronous index build; first render only after the index is ready | Approved | Architect | No half-built search; main thread not blocked | 8.5 |
| AD-12 | Empty query bypasses search; unmatched query shows a zero-result state; deterministic ordering | Approved | Brief, Architect | Explicit behaviour | 8.6–8.9 |
| AD-13 | Dataset, index and freshness replaced atomically as one snapshot; replacement index built before the swap; failure keeps the old snapshot | Approved | Brief | No mixture of old records and new index | 7.7, 8.5 |
| AD-14 | Supported maximum 10,000 products per business; enforced pre-publication; tested | Approved | Brief | Bounds the design and the tests | 6.15 |
| AD-15 | One catalogue file; no shards, progressive loading or partial results | Approved | Brief | Simplest architecture that the evidence supports | 6.1, 7.4 |
| AD-16 | Catalogue, stock and taxonomy are all required; any failure is fatal at initial load; a failed refresh keeps the old snapshot | Approved | Brief, Architect | Incomplete data never looks complete | 7.10 |
| AD-17 | A 404 on a data file triggers one manifest re-fetch and at most one pipeline restart | Approved | Architect | Handles republish races without loops | 7.6 |
| AD-18 | Explicit loading, slow-loading, failure and refresh-failure states | Approved | Brief | Users always know the state | 7.13 |
| AD-19 | Fetch timeout 15 s, one retry after 800 ms for network, timeout and 5xx; update check every `behaviour.updateCheckMinutes` (default 30) | Approved | Architect | Reasonable defaults | 7.2, 7.7 |
| AD-20 | URL state uses `cms_q`, `cms_cat`, `cms_av`, `cms_sort` and `cms-product`; no fragment state; `pages` not in the URL | Approved | Brief | Host fragments and parameters are never touched | 12.1 |
| AD-21 | Query rewriting preserves foreign parameters and the fragment byte for byte | Approved | Architect | Never overwrite host URL state | 12.2 |
| AD-22 | History rules: typing replaces; category, availability, sort and dialog open push; **every close by control replaces, and the CMS never calls `history.back()`**; all calls pass `history.state` unchanged (AD-58) | Approved | Architect, Review (R3-1, R3-2) | Host navigation can never be undone by the CMS; host state is never discarded | 12.3 |
| AD-23 | `destroy()` never calls `history.back()`; removes only `cms-product`; leaves other CMS parameters; passes `history.state` unchanged | Approved | Brief (document), Architect | No dangling dialog state; remount restores view | 12.7 |
| AD-24 | Invalid, nonexistent or ineligible `cms-product` is ignored and only that parameter is removed | Approved | Brief (document), Architect | No error for stale links; no leakage of hidden products | 12.6 |
| AD-25 | One `config/site.config.json` with six sections: `paths`, `ui`, `search`, `catalogue`, `behaviour`, `features`; no contact, currency or label keys | Approved | Brief | Single file, modular sections | 6.2 |
| AD-26 | Mandatory: `schemaVersion`, `paths.data` (no default). Everything else optional with explicit defaults; mandatory failure is fatal and requests no dataset | Approved | Brief, Architect | Failed config can never select a wrong location | 6.2 |
| AD-27 | Each module receives only its configuration section (or primitive values) | Approved | Brief | Modular boundaries | 5.4 |
| AD-28 | `configUrl` optional with default `/config/site.config.json`; the strings URL derives from `import.meta.url`; no `cmsBase` option | Approved | Architect | `import.meta` is available in B1 | 5.1, 15.2 |
| AD-29 | Browser baseline B1 (Chrome/WebView/Edge 80, Firefox 78, Safari 14); ES2020 syntax; banned-API list | Approved | Architect | Reasonable modern baseline; matches MiniSearch's needs | 4.2, 4.3 |
| AD-30 | Below B1: host fallback if the module cannot parse; panel if only a feature is missing | Approved | Architect | Host page always preserved | 4.2, 13 |
| AD-31 | Price: JSON number, major units, 0.01 to 10,000,000, at most two decimals; invalid means not eligible; never rounded | Approved | v0.4, Architect | Preserves the contract without floating-point surprises | 6.14 |
| AD-32 | Price formatting through `Intl.NumberFormat` with the manifest currency; whole numbers without decimals; two-minor-digit currencies only | Approved | Architect | Locale-correct, no manual rounding | 6.14 |
| AD-33 | Tax: price displayed as published; no tax wording | Approved | Architect | Tax semantics belong to the business and Publisher | 6.14 |
| AD-34 | `lastSyncAt` advances after every successful sync (manifest-only commits allowed); `datasetVersion` only when data changes; failure advances neither; neither implies snapshot consistency (AD-57) | Approved | v0.4, Brief | Distinct semantics | 6.3, 6.3.1 |
| AD-35 | Eligibility: valid catalogue record, valid stock entry with valid price, supported status | Approved | v0.4, Brief | Never show unavailable items as available | 6.8 |
| AD-36 | Image ids are validated 16-hex hashes; no paths or URLs in product data; manifest-based resolution; same-origin in the MVP (`paths.imageOrigins` empty) | Approved | v0.4, Brief | Safe image delivery | 10 |
| AD-37 | All images are square WebP at every width | Approved | Architect (prior draft) | No layout shift | 10.2 |
| AD-38 | Letter-tile placeholder without a request | Approved | Architect | No dependency on an image file | 10.6 |
| AD-39 | Missing or unknown category → `__other`, labelled `Other` | Approved | Architect | A valid product is never hidden for lack of a category | 6.4 |
| AD-40 | Canonical JSON serialisation; first 8 hex of SHA-256 in file names; image id from source bytes plus profile string | Approved | Architect | Deterministic and verifiable | 6.1, 10.1 |
| AD-41 | v1 excludes `gtin`, MRP, cost, quantity and any internal field | Approved | v0.4, Architect | Public-data safety | 6.5, 6.13 |
| AD-42 | Availability filter: multi-select chips on the supplied status, AND with search and category | Approved | v0.4, Architect | Simple and predictable | 8.7 |
| AD-43 | Category control: native `<select>` with optgroups and counts ignoring the category filter | Approved | Architect | Accessible, mobile-friendly | 5.6, 8.7 |
| AD-44 | Sorting deterministic with `id` tie-break; never relies on sort stability | Approved | Architect | Engine independence | 8.7 |
| AD-45 | Native `<dialog>` with a fallback implementation | Approved | v0.4, Architect | Accessibility and older browsers | 5.9 |
| AD-46 | CSS isolation by scoped naming and a lint rule; Shadow DOM not used | Approved | v0.4 | One-way guarantee is enforced and tested | 11 |
| AD-47 | Freshness: exact banner text, 36 h strict threshold from `lastSyncAt`, no closure logic | Approved | v0.4, Brief | Confirmed behaviour | 9 |
| AD-48 | `mountCatalogue` never rejects; one instance per page; `cms:ready` fires again after refresh | Approved | Architect | Host safety | 5.1, 5.3 |
| AD-49 | Development tooling: `ajv`, `sharp`, `playwright`, `acorn`, Node 20 or newer; none ships | Approved | Architect | Tooling only | 4.1 |
| AD-50 | Copy-only distribution: no bundler, minifier or transpiler | Approved | v0.4 | Self-contained, nothing to break | 15.3 |
| AD-51 | Demo data uses fictional names only; no real business or customer data | Approved | Brief, Architect | Compliance | 17.1 |
| AD-52 | Testing: `node:test` plus Playwright with CDP throttling; real-device checks are manual | Approved | Architect | Honest measurement | 14 |
| AD-53 | All UI text comes from the string table; the banner wording is not configurable | Approved | v0.4, Architect | Identical wording on every site | 9.5 |
| AD-54 | Kit products: no special handling; a kit is an ordinary product with its own id and price | Approved | Architect | Safe MVP default; composition deferred (D-07) | 6.5 |
| AD-55 | The low-stock threshold belongs to the POS Worker; the safe default when none is configured is to publish stock-tracked items as `in` (never `low`) | Approved | Architect | Never claims scarcity without a rule | 6.7, 16 |
| AD-56 | Accessibility baseline (labels, focus, keyboard, contrast, live regions) with a fallback dialog and plain-text failure content | Approved | Architect | Usable on every supported browser | 12.8 |
| AD-57 | **Publication snapshot consistency** is owned by the producer (CPC server / Publisher): it generates and validates the catalogue, stock and taxonomy files as one publication snapshot in staging, checks cross-file integrity before publication, makes the manifest available only after full validation, **commits the complete validated snapshot and manifest together, and never intentionally publishes or commits an incomplete or mismatched snapshot**. It keeps the previous snapshot's hashed files in the publication source for the retention period. **This is a producer-side commitment, not a visitor-visible one:** no GitHub Pages visibility order, atomicity or immediate serving of every file is assumed. The visitor-side guarantee rests on immutable content-hashed files, manifest revalidation and the 404 re-sync (7.6), and means "the files the manifest names, or a safe CMS failure"; real propagation behaviour is a verification item (15.6). The CMS keeps only basic runtime guards. `lastSyncAt`, `datasetVersion` and snapshot consistency are three distinct things | Approved | Review (Issue C, R3-3, R4-1), Architect | Consistency cannot be inferred from `datasetVersion` or from deployment order; no duplicated validation in the browser; CMS MVP unchanged | 6.3.1, 6.11, 7.6, 15.6, 16 |
| AD-58 | History safety: the CMS does not mark history entries, reserves no `history.state` key, never calls `history.back()`/`forward()`/`go()`, and passes the current `history.state` unchanged to every `pushState`/`replaceState`. Explicit close uses `replaceState`; browser Back/Forward use `popstate`. A marker, token or product id cannot prove entry ownership because a host copying state copies them. Cost: a redundant Back step after closing by control and no Forward reopen after it; reinstating `back()` is deferred (D-18) | Approved | Review (R3-1, R3-2), Architect | Correctness and host navigation safety over convenience; no host integration complexity | 12.3.1 |
| AD-59 | Host navigation while a dialog is open: the CMS does not patch or wrap the host's History API, does not poll and does not intercept navigation globally; `pushState`/`replaceState` fire no `popstate`, so a host push without `cms-product` is not detected and the dialog stays open without any history write; a host that removes the catalogue in a client-side route change calls `destroy()` before the transition; the CMS never undoes host navigation. Static multi-page sites need nothing | Approved | Review (R4-2), Architect | Keeps the MVP simple; no host integration API; safe in every order | 12.3.1, 12.7, 5.2 |

### 18.3 Deferred register (future phases, with scope boundaries)

| ID | Deferred item | Status | Scope boundary |
|---|---|---|---|
| D-01 | Project-site hosting (`/<repository>/` paths) | Deferred | Not a requirement; unsupported and untested. Locations are configurable values only |
| D-02 | Catalogue shards, progressive loading, background merging, partial search results | Deferred | Revisit only on the triggers in 6.15 |
| D-03 | External image origins or CDN | Deferred | Mechanism present (`paths.imageOrigins`, https base); unused and empty in the MVP |
| D-04 | Zero-decimal and three-decimal currencies | Deferred | MVP formats two-minor-digit currencies only |
| D-05 | Typo, fuzzy, multilingual, transliterated, description, attribute and pack-size search | Deferred | Not in the MVP search |
| D-06 | Tax-inclusive or exclusive display and tax wording | Deferred | MVP shows the published price as given (AD-33) |
| D-07 | Kit and bundle composition | Deferred | MVP treats a kit as an ordinary product (AD-54) |
| D-08 | Low-stock threshold configuration | Deferred | POS Worker (Scope B); safe default AD-55 |
| D-09 | MRP and unit-price compliance fields | Deferred | Needs a contract change |
| D-10 | Multi-location stock | Deferred | Single stock location |
| D-11 | Shadow DOM isolation | Deferred | Only if T-ISO tests fail and a scoped-CSS fix is impossible (11.7) |
| D-12 | SEO | Deferred | No requirement |
| D-13 | Family and other-pack-size display | Deferred | `family` is carried but unused |
| D-14 | POS Worker, Sync API, CPC, Publisher, OSPOS adapter, shop-closure handling | Deferred | Scope B; the contract is the only interface |
| D-15 | Ordering, cart, checkout, payments, WhatsApp ordering | Deferred | Not in the MVP |
| D-16 | Performance contingencies: deferred search enablement, slim search file, precomputed index, split catalogue, `modulepreload` | Deferred | Applied only after a measured miss and your approval (14.5) |
| D-17 | Offline use, service worker, local persistence | Deferred | Not in the MVP |
| D-18 | Closing the dialog with `history.back()` (so the closed entry disappears and Forward reopens it) | Deferred | Needs a technique that distinguishes the exact CMS-created history entry from a host copy of its state, or an explicit host integration contract; neither exists (12.3.1). Not in the MVP |

### 18.4 Environment assumptions and how each is verified

| Assumption | Verification |
|---|---|
| GitHub Pages serves static files over HTTPS with gzip and honours the manifest revalidation; no file-by-file visibility order or deployment atomicity is assumed (6.3.1) | `docs/deploy-check.md` (you) |
| Customer browsers meet B1 | Feature check, ES2020 lint, `docs/device-checklist.md` |
| Node 20 or newer is available for tooling | `engines` field, Phase 0 check |
| Client clocks are roughly correct | Not detectable; behaviour documented (F-32, 9.10) |
| A single currency with two minor digits (INR) per site | Documented limit (AD-32, D-04) |
| MiniSearch 7.2.0 keeps behaving as the golden tests require | T-SEARCH-*, T-MINISEARCH |
| A single catalogue file is fast enough at 10,000 products on a low-end phone | T-PERF-*, device checklist; triggers in 6.15 |

### 18.5 Actions needed from you (none is an open architecture decision)

1. **Review and approve** this document.
2. **AD-06:** a dev-only `ajv` validator is the default. If you object to Ajv in any role, say so and the validator becomes a hand-written checker of the schema subset in use (more code, more drift risk). The CMS runtime is Ajv-free either way.
3. **Manual verifications only you can do:** the GitHub Pages and custom-domain checklist (15.6) and a real low-end Android device run (14.2), after implementation.
4. **Observation:** `cms-product` mixes a hyphen with the underscore style of the other parameters, exactly as written in the brief. It is implemented as specified.
5. **Next step after approval:** `Instructions.md` Revision 2.5 has been written against this document (18.7). Implementation does not start before you approve it (gate G0 in that document).

### 18.6 Review disposition

**Issues from the previous architecture review:**

| Issue | Resolution | Where |
|---|---|---|
| A. Deployment paths | User Site at the domain root; root-relative paths; project-subpath hosting deferred | 15.1, 15.2, AD-01..04 |
| B. Runtime validation | Pre-validated JSON; L1/L2/L3 split; no runtime schema engine | 6.11, AD-05..07 |
| C. Progressive or partial loading | Single catalogue file; all three files required; no partial results | 6.1, 7.4, 7.10, AD-15, AD-16 |
| D. URL fragment ownership | Namespaced query parameters; fragments untouched | 12, AD-20..24 |
| E. Configuration fallback | Mandatory versus optional keys, defaults, fatal behaviour, no wrong-location fallback | 6.2, AD-26 |
| F.1 Browser compatibility | Baseline B1, required APIs, fallbacks | 4.2, AD-29, AD-30 |
| F.2 Price representation | Number, two decimals, no rounding, `Intl` formatting | 6.14, AD-31..33 |
| F.3 Cross-file consistency | CR-01..CR-13 owned by L1; runtime defensive behaviour only | 6.11, 6.12 |
| F.4 `lastSyncAt` versus `datasetVersion` | Distinct semantics, table | 6.3, AD-34 |
| F.5 Configuration and data failures | Fatal initial versus recoverable refresh | 7.10, 13, AD-16 |
| F.6 Search index consistency | Snapshot swap, replacement index built first | 7.7, 8.5, AD-13 |
| F.7 Product visibility | Eligibility rule | 6.8, AD-35 |
| F.8 Image paths | Ids only, validated, same-origin | 10, AD-36 |

**Issues from the second review round (Revision 2.1):**

| Issue | Resolution | Where |
|---|---|---|
| R2-A. Browser history state ownership | Generic `cmsDialog` flag first replaced by a namespaced marker, then (third round, R3-1) the marker itself removed: see the third-round table | 12.3.1, AD-22, AD-58, AC-35 |
| R2-B. MiniSearch ranking semantics | Boosts 3/2/1 kept; wording changed to a relevance preference decided by MiniSearch's score; no absolute field ordering claimed; deterministic tie-break only; tests for different fields, multi-token across fields, combined matches and equal scores | 8.1, 8.4, 8.6, 14.4, AC-06, AC-09, AD-09, AD-44 |
| R2-C. Publication snapshot consistency | Producer-owned, manifest-last publication of one validated snapshot; `lastSyncAt`, `datasetVersion` and snapshot consistency defined as three distinct things; CMS keeps only basic guards; no new manifest field | 2.5, 6.3.1, 6.11, 6.12, 7.3, 7.6, 16, AD-07, AD-34, AD-57, AC-36 |

**Issues from the third review round (Revision 2.2):**

| Issue | Technical problem found | Resolution | Where |
|---|---|---|---|
| R3-1. History marker can be copied by the host | A host calling `history.pushState(history.state, …)` while a dialog is open creates a host entry carrying a verbatim copy of the marker, token and product id, with the same `cms-product`; all four ownership checks pass and `history.back()` undoes the host's navigation. No token can fix this because a host copying state copies it | The CMS marks nothing and never calls `history.back()`/`forward()`/`go()`. Explicit close uses `replaceState`; Back/Forward use `popstate`. Forward-reopen after a control close is given up; re-adding `back()` is deferred | 5.2, 12.3, 12.3.1, 12.4, 12.5, 12.7, AD-22, AD-23, AD-58, D-18, AC-35, T-URL-HIST-*, T-URL-HOSTPUSH-1..3 |
| R3-2. Non-plain host state | The marker design replaced a string, array or class-instance state by a marker-only object, replaced non-plain state by `null` on category/availability/sort pushes, and could overwrite a host `__cmsCatalogueV1` | The CMS writes no state: every history call passes `history.state` unchanged; no key is reserved; cases for null, plain, string, array, other cloneable and pre-existing `__cmsCatalogueV1` are tested | 12.3.1, AD-58, AC-35, T-URL-HIST-2, T-URL-HIST-4 |
| R3-3. Publication ordering and GitHub Pages | "Hashed files first, manifest last" and "a single commit" were read as a visitor-visible guarantee, which GitHub Pages does not promise | Staging/validation, commit construction and deployment visibility separated; the guarantee rests on immutable hashed files, retention, manifest revalidation and the 7.6 re-sync; visibility behaviour is a verification item | 2.5, 6.3.1, 7.3, 15.6, 16, 18.4, AD-57, AC-36 |

**Issues from the fourth review round (Revision 2.3):**

| Issue | Resolution | Where |
|---|---|---|
| R4-1. Publication wording implied visitor-visible guarantees | Producer obligations reworded to "never intentionally publish or commit an incomplete or mismatched snapshot"; the commit holds the complete validated snapshot and manifest; previous hashed files are kept **in the publication source**; no promise that GitHub Pages serves every file immediately or atomically; 15.6 verification unchanged | 6.3.1, 7.3, 16, AD-57, AC-36 |
| R4-2. Host SPA navigation while a dialog is open | `pushState` fires no `popstate`; the CMS does not patch, poll or intercept; a host push without `cms-product` is not detected and nothing is written or undone; hosts that remove the catalogue in a client-side route change call `destroy()` first | 5.2, 12.3.1, 12.4, 12.7, AD-59, AC-35, T-URL-HOSTPUSH-1..3 |

**Decisions of the fifth round (Revision 2.4), approved by the user:**

| Item | Resolution | Where |
|---|---|---|
| PSC-1. AC-36 wording ambiguity (staging versus writing the manifest) | The user approved the clarification: AC-36 now reads that the generator stages the complete candidate snapshot, including its manifest, validates the complete snapshot, and only then publishes it to the destination, writing the manifest last. This is a wording clarification only: 6.3.1 already defined the staged snapshot as including the manifest and validated as a whole; no guarantee was added or weakened and none is claimed about GitHub Pages visibility. The 2.5 diagram and the 6.3.1 layer table were aligned to it | AC-36, 2.5, 6.3.1 |
| Initial `cms/VERSION` | The user approved `1.0.0` | 3.1, 3.2 |
| Development dependency versions | The user approved exact pins `ajv@8.20.0`, `sharp@0.35.6`, `playwright@1.66.0`, `acorn@8.19.0`, with the runtime dependency `minisearch@7.2.0` unchanged and a Node.js minimum of 20.9.0 for the implementation (stricter than the 20-or-newer of AD-49 because of `sharp`). The pins are recorded in `Instructions.md`, not in the architecture | 4.1, AD-49 |

**Decision of the sixth round (Revision 2.5), approved by the user:**

| Item | Resolution | Where |
|---|---|---|
| Q2. 15.4 verification wording versus the byte-identical MiniSearch 7.2.0 file | The literal "no `fetch(`" could never hold, because the pinned library defines `SearchableMap#fetch`, a Map lookup. The wording now states the intent: no `import` or dynamic `import()`, no global or bare `fetch`, no `XMLHttpRequest`, no absolute-URL string literal, checked on the syntax tree, with `SearchableMap#fetch` permitted. A wording correction only: the byte-identity, pinning, provenance and no-network requirements are unchanged, and the implementation already enforces this intent | 15.4, AC-27 |

**Previous draft's decisions (old `AD-nn`):** AD-01 ES2018 → revised to ES2020 (AD-29), copy-only distribution kept (AD-50). AD-02 runtime lite validators with a parity test → replaced by minimal guards (AD-05). AD-03 dev dependencies → AD-49 and AD-06, with MiniSearch added as a runtime dependency (AD-08). AD-04 square images → AD-37. AD-05 no `gtin` → AD-41. AD-06 no labels in config → AD-53. AD-07 no contact details in config → AD-25. AD-08 fictional names → AD-51. AD-09 `cmsBase` → removed (AD-28). AD-10 sort auto → AD-44. AD-11 category select → AD-43. AD-12 shard order → obsolete (AD-15). AD-13 refresh semantics → AD-13. AD-14 `pages` not in URL → AD-20. AD-15 fetch constants → AD-19. AD-16 canonical JSON → AD-40. AD-17 strict producers, tolerant consumer → AD-05 and AD-07. AD-18 tie-break → AD-44. AD-19 history rules → AD-22. AD-20 runtime-built `\p` regex → obsolete (baseline B1 supports it). AD-21 single instance → AD-48. AD-22 Playwright → AD-52. AD-23 letter tile → AD-38. AD-24 `dataBase` pattern → `paths.data` (AD-26). AD-25 dialog → AD-45. AD-26 `__other` → AD-39. AD-27 `cms:ready` re-fire → AD-48. AD-28 Node 20 → AD-49.

**Previous open items (`[O]`):** O-1 Kits → AD-54, D-07. O-2 tax-inclusive price → AD-33, D-06. O-4 low-stock threshold → AD-55, D-08. O-10 browser floor → AD-29. O-12 availability filter → AD-42. O-A CPC stores status only → 16, D-14. O-D uncategorised → AD-39. Remainder of O-B (closure handling) → D-14, not designed.

**Previous proofs of concept (`[PoC]`):** PoC-1 Pages revalidation → manual check (15.6). PoC-2 search speed → T-PERF-SEARCH. PoC-3 module-load cost → T-PERF-E2E (contingency D-16). PoC-4 flat image directory → T-IMGDIR. PoC-5 `\p{L}` support → resolved by B1. PoC-6 low-end device → P6 profile plus manual checklist.

**Previous assumptions (`[A]`):** each is either a decision above, an environment assumption with a verification (18.4), or retired (the ~2019 browser floor is replaced by B1).

### 18.7 Impact on `Instructions.md`

The earlier `Instructions.md` draft was written against the previous architecture and was obsolete. It has been rewritten against this document (`Instructions.md` Revision 2.5 matches this Revision 2.5). The principal changes it needed are kept here for the record: remove shards and the shard loader and shard tests; replace runtime validators with guards and the removed parity test with the smaller one; add the MiniSearch vendoring phase and its provenance tests; replace `cmsBase` and `#cms-p` with `import.meta.url` and `cms-product`; change the source level to ES2020 and the lint to `lint-source`; add the six-section configuration and its mandatory-key behaviour; add the 10,000 and 10,001 datasets, the deployment tests and the price tests; replace the acceptance-criteria mapping with AC-01..AC-36; implement the history rules of 12.3.1 (no marker, no `history.back()`, state passed through unchanged) and their tests (T-URL-HIST-*, T-URL-HOSTPUSH-*); replace the ranking wording and tests (8.6); make the generator and validator stage the whole publication snapshot and write the manifest last, without assuming deployment visibility order (6.3.1); update the `package.json` dependency policy (exactly `minisearch`); and add the manual deployment and device checklists to the final acceptance. It was deliberately not modified in this task.

### 18.8 Final Architecture Audit

- [x] Every issue of the previous review (A, B, C, D, E, F.1–F.8) is resolved (18.6).
- [x] The second- and third-round issues are resolved throughout: no history marker, token or `cmsDialog`-style flag exists in the design (`cmsDialog` and `__cmsCatalogueV1` appear only as host-property test cases and in the disposition text); the only `history.back()` mentions state that it is never called (12.3.1, 12.7, 5.2, AD-23, AD-58, D-18); every history call passes `history.state` unchanged; no text claims an absolute name > brand > category ordering; `lastSyncAt`, `datasetVersion` and snapshot consistency are defined once (6.3.1); no text assumes GitHub Pages deployment atomicity or file visibility order (2.5, 6.3.1, 15.6, 16, AD-57). Publication guarantees are stated in one vocabulary: the producer never intentionally publishes or commits an incomplete or mismatched snapshot and keeps previous hashed files in the publication source (producer-side); the visitor-side guarantee is only "the files the manifest names, or a safe CMS failure" (6.3.1, AD-57, 16). The CMS does not patch, poll or intercept the host's History API, and the `destroy()`-before-route-change contract is documented once (12.3.1, AD-59) and consistent with 5.2, 12.4 and 12.7.
- [x] Every previous `[R]` was converted into a numbered decision or retired with a stated reason (18.6, old `AD-nn` mapping).
- [x] Every previous `[A]` is a decision, a verified environment assumption (18.4), or retired.
- [x] Every previous `[O]` is resolved by a decision or deferred with a scope boundary (18.6, 18.3).
- [x] Every previous `[PoC]` has a named test with an acceptance criterion, or is resolved by the baseline (18.6, 14.7).
- [x] No unresolved MVP architecture decision remains; everything deferred is future-phase and listed in 18.3.
- [x] Obsolete mechanisms are removed everywhere: shards and progressive loading (AD-15), fragment-based dialog state (AD-20), runtime schema validation (AD-05), project-subpath requirement (AD-01), `cmsBase` (AD-28). The only remaining occurrences are in deferral and disposition text. **Test T-ARCH** enforces the absence of `shard` in code, schemas and fixtures.
- [x] Diagrams (2.1, 2.2, 2.5), repository tree (3.1), component table (2.3), dependency rules (2.4), lifecycle (5.2, 7.1), configuration (6.2), schemas and examples (6), search (8), loading (7), URL state (12), images (10), failure modes (13), browser baseline (4.2), testing (14), deployment (15) and the register (18.2) describe one architecture.
- [x] Schemas and every example were machine-checked: all schemas are valid JSON Schema 2020-12 and every valid example passes its schema (see the verification note in the delivery message).
- [x] The 19 acceptance criteria of the revision brief are addressed: root deployment (15), validation separation (6.11), MiniSearch as a distributed runtime dependency (4.1, 15.4), search from JSON (8.2), AND, prefix, weights and ranking (8.4–8.6), the 10,000 limit (6.15, AC-19), simple loading (7), no shard remnants (AC-17), URL safety (12, AC-10), single configuration file (6.2), configuration fallback (6.2, AD-26), browser baseline (4.2), price (6.14), dataset integrity (6.11–6.12), review findings (18.6), no contradictions (this audit), no unresolved MVP decisions (18.2–18.3), future phase separation (16, 18.3), and enough detail for an implementation agent (the whole document).
- [x] Targets are distinguished from measured results (14.5); the only measured figures in this document are labelled as the architect's probe or as facts about the MiniSearch package file (6.15, 14.2).

— End of Architecture.md —