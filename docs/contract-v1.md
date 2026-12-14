# Contract v1 — human-readable summary

This page summarises the published-data contract of the CMS-First MVP and points to its
normative sources. It is **not** a second specification: if this summary and a schema or
`Architecture.md` differ, the schema and `Architecture.md` win. Schema text is deliberately
not copied here.

## Normative sources

- JSON Schemas (2020-12): [`schemas/`](../schemas/) — [`common`](../schemas/common.v1.json),
  [`site-config`](../schemas/site-config.v1.json), [`manifest`](../schemas/manifest.v1.json),
  [`taxonomy`](../schemas/taxonomy.v1.json), [`catalog`](../schemas/catalog.v1.json),
  [`stock`](../schemas/stock.v1.json).
- Data architecture and rules: [`Architecture.md`](../Architecture.md) section 6
  ([principles and conventions](../Architecture.md#61-principles-and-file-level-conventions),
  [schema versioning](../Architecture.md#610-schema-versioning-and-compatibility),
  [validation responsibilities](../Architecture.md#611-validation-responsibilities-ad-05-ad-06-ad-07),
  [cross-file rules](../Architecture.md#612-cross-file-integrity-rules-owned-by-l1-toolsvalidatemjs)).
- Fixtures: [section 14.8](../Architecture.md#148-fixtures).
- Vendored search library: [section 15.4](../Architecture.md#154-minisearch-distribution-pinning-update-and-verification-ad-08).

## Documents

| Document | Published path | Schema | Specification |
|---|---|---|---|
| Site configuration | `config/site.config.json` | [`site-config.v1.json`](../schemas/site-config.v1.json) | [6.2](../Architecture.md#62-site-configuration--configsiteconfigjson-c) |
| Manifest | `data/manifest.json` | [`manifest.v1.json`](../schemas/manifest.v1.json) | [6.3](../Architecture.md#63-manifest--datamanifestjson) |
| Taxonomy | `data/taxonomy.<hash>.json` | [`taxonomy.v1.json`](../schemas/taxonomy.v1.json) | [6.4](../Architecture.md#64-taxonomy--datataxonomyjson) |
| Catalogue | `data/catalog.<hash>.json` | [`catalog.v1.json`](../schemas/catalog.v1.json) | [6.5](../Architecture.md#65-catalogue--datacatalogjson) |
| Stock | `data/stock.<hash>.json` | [`stock.v1.json`](../schemas/stock.v1.json) | [6.6](../Architecture.md#66-stock-data--datastockjson) |

`common.v1.json` holds the shared definitions referenced by the other schemas. Every
document carries an integer `schemaVersion`; v1 is the current contract. Additive optional
fields keep version 1, while removing, renaming or re-typing a field requires a new major
version ([6.10](../Architecture.md#610-schema-versioning-and-compatibility)). Unknown keys
are ignored by the runtime. Quantities, cost/supplier fields, URLs, paths inside product
records and the other items of [6.13](../Architecture.md#613-forbidden-in-public-data-c)
must never appear in public data.

## Snapshot and file names

A published dataset is one `manifest.json` plus exactly three hashed data files (taxonomy,
catalogue, stock) plus images — there are no shards. The manifest references the data files
and is the only file without a hash in its name. Every hashed file carries the first eight
hexadecimal characters of the SHA-256 of its exact bytes and is immutable; a change
produces a new file name and a new manifest
([6.1](../Architecture.md#61-principles-and-file-level-conventions),
[6.3.1](../Architecture.md#631-publication-snapshot-consistency-c-ad-57)).

Hashing operates on the exact file bytes, so producers and consumers share one canonical
serialisation. `tools/lib/canonical.mjs` implements the project's canonical JSON
([AD-40](../Architecture.md#61-principles-and-file-level-conventions)); the manifest is the
documented exception (pretty-printed, trailing newline).

## Validation layers

The MVP consumes pre-validated JSON and separates three layers
([6.11](../Architecture.md#611-validation-responsibilities-ad-05-ad-06-ad-07)):

- **L1 — pre-publication validation**, owned by `tools/validate.mjs` now and reusable by
  the future Publisher. It applies all five schemas to the whole publication snapshot
  (configuration when present, manifest and every referenced file), checks hashes embedded
  in file names, applies every cross-file rule **CR-01..CR-13**
  ([6.12](../Architecture.md#612-cross-file-integrity-rules-owned-by-l1-toolsvalidatemjs)),
  and checks that referenced image files exist for every manifest width. Failures identify
  the file and rule id, and the process exits non-zero.
- **L2 — runtime guards** (`core/guards.js`, `core/config.js`) are the minimal structural
  checks G-01..G-11. They never use a schema engine, never repair data and never throw.
- **L3 — runtime error handling** (`core/loader.js`, `app.js`, `ui/*`) survives malformed
  JSON, failed fetches and refresh failures.

The CMS deliberately does **not** repeat hash, count, duplicate-id or cross-file checks at
runtime. Defensive behaviour exists (first duplicate wins, orphan stock ignored, unknown
category falls back to `__other`, missing image becomes a placeholder), but it is not a
substitute for L1.

Run the validator against a site-root-shaped directory:

```sh
npm run validate -- sites/<site>
```

The same tool accepts any staging directory containing `data/` and `img/`, which is how a
future generator validates a candidate snapshot before publication
([6.3.1](../Architecture.md#631-publication-snapshot-consistency-c-ad-57)).

## Contract values worth knowing

- **Prices** are JSON numbers in major currency units, from `0.01` to `10,000,000`, with at
  most two decimal places; the CMS compares and formats them but never rounds. A price that
  violates the rule makes the product ineligible
  ([6.14](../Architecture.md#614-price-representation-and-formatting-ad-31-ad-32-ad-33)).
- **Catalogue size** is limited to 10,000 products per business, enforced before publication
  by the schema and CR-05 ([6.15](../Architecture.md#615-supported-catalogue-size-and-data-size-ad-14-ad-15)).
- **Images** are same-origin WebP files named `<imageId>_<width>.webp`; their location comes
  only from the manifest's `images` block and configuration, never from product data
  ([6.1](../Architecture.md#61-principles-and-file-level-conventions)).

## Fixtures and tests

Contract fixtures live under [`fixtures/contract/`](../fixtures/contract/): one valid file per
schema plus boundary values in [`valid/`](../fixtures/contract/valid/), and one defect per
file in [`invalid/`](../fixtures/contract/invalid/), including one fixture per CR rule. The
10,000-product boundary file is generated on demand by the test rather than committed. The
authoritative fixture inventory is [14.8](../Architecture.md#148-fixtures); the executable
checks are in [`tests/integration/validate.test.mjs`](../tests/integration/validate.test.mjs)
(T-VALIDATE-*). Unit tests for the schema compilation and canonical hashing are under
[`tests/unit/`](../tests/unit/).

## Vendored search library

Search uses MiniSearch **7.2.0**, the only runtime dependency. The distribution file is
copied byte-identically from `node_modules/minisearch/dist/es/index.js` to
[`cms/src/vendor/minisearch/minisearch.js`](../cms/src/vendor/minisearch/minisearch.js);
[`LICENSE.txt`](../cms/src/vendor/minisearch/LICENSE.txt) and
[`PROVENANCE.json`](../cms/src/vendor/minisearch/PROVENANCE.json) travel with it.
`npm run vendor:lib` regenerates the copy; T-MINISEARCH and T-DEPS verify the version,
bytes, hash, licence and the exact dependency set
([15.4](../Architecture.md#154-minisearch-distribution-pinning-update-and-verification-ad-08),
AD-08). No CDN or other network origin is used at runtime.
