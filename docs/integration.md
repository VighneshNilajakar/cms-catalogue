# Integrating the CMS catalogue into a site

This document is the integration contract for the reusable CMS catalogue module (Scope A, static). The source of truth is [`Architecture.md`](../Architecture.md) (see §5.1, §12, §15.3, §15.5). Where this document and `Architecture.md` disagree, `Architecture.md` wins.

## What you get

`cms/` is a self-contained, vendored copy of the CMS runtime (ES modules + CSS + the vendored MiniSearch file). A site hosts it as static files at the domain root and supplies its own config, data and images.

## Six integration steps (§15.3)

1. **Copy `cms/` into the site root.** Use the built/vendored copy (`npm run build` then `npm run vendor -- <site>`, or copy `cms/dist/` to `<site>/cms/`). The site pins the CMS version it contains; upgrading is an explicit re-vendor and redeploy.
2. **Add `config/site.config.json`.** Must satisfy `schemas/site-config.v1.json` (see §6.2). `paths.data` is mandatory and must be a root-relative origin path; there is no default dataset location.
3. **Add the data directory and images.** Publish the validated snapshot (manifest + hashed `catalogue.*.json`, `stock.*.json`, `taxonomy.*.json`) under the configured data path, and images under the manifest `images.base` (same-origin). Generate/validate with `node tools/gen-data.mjs --site <name>` and `node tools/validate.mjs sites/<name>`.
4. **Add the container, the stylesheet link and the module script** (root-relative paths, site served at the domain root). The host provides exactly one element with class `cms-root`; the CMS renders only inside it. Existing container children are the static fallback (kept visible if the module never runs; restored by `destroy()`). The host links the stylesheet; the CMS never injects `<style>` or `<link>`.

   ```html
   <section id="catalogue" class="cms-root" aria-label="Product catalogue">
     <p>The product catalogue needs JavaScript. If it does not appear, please call us.</p>
   </section>
   <link rel="stylesheet" href="/cms/styles/cms.css">
   <script type="module">
     import { mountCatalogue } from "/cms/cms.js";
     mountCatalogue(document.getElementById("catalogue"));
   </script>
   ```

   `mountCatalogue(container, options?)` returns `Promise<Handle>` and **never rejects**. `options.configUrl` (optional, default `"/config/site.config.json"`) must match the origin-path file pattern. Handle: `{ destroy(): void, refresh(): Promise<boolean>, version: string }`. One instance per page; a second mount on the same container replaces the first, on a different container shows an error panel.
5. **Add `.nojekyll`.** An empty file at the site root so GitHub Pages serves files as-is.
6. **Do not use the five reserved URL parameter names.** (See below.)

## Reserved URL parameter names (§12.1)

The CMS owns **exactly these five query-parameter names**. The host must not use them. Every other query parameter, the path, and the entire fragment belong to the host and are never changed by the CMS. The CMS uses no fragment-based state.

| Name | Meaning | Omitted when |
|---|---|---|
| `cms_q` | search text (trimmed, max 80 chars) | empty |
| `cms_cat` | category id or `__other` | all categories |
| `cms_av` | comma list of `in`, `low`, `avail` | all three on |
| `cms_sort` | `name`, `price_asc`, `price_desc` | auto |
| `cms-product` | open product id (hyphenated, as written) | no dialog open |

`pages` (Show more) is never in the URL. There is no other reserved name or pattern.

## `destroy()` before a route change (§12.3.1, AD-59)

The CMS does **not** monkey-patch, wrap or poll the History API and installs no global navigation interception; its only history listener is `popstate`. `history.pushState` / `replaceState` dispatch no `popstate`, so the CMS cannot learn that the host changed the URL that way.

- **If the host changes route in a way that makes the catalogue disappear or no longer apply** (removes/replaces the container, or navigates to a view without it), the host **must call `destroy()` on the mounted instance before the route transition** (ideally before its own `pushState`). `destroy()` closes any open dialog and, only if the current URL contains `cms-product`, removes that one parameter with `replaceState`; because it runs first, it cleans the entry the user is leaving and cannot disturb the host's new entry.
- If the host pushes first and calls `destroy()` afterwards, `destroy()` finds no `cms-product` in the new URL and writes nothing (a leftover dialog entry may remain in the older history position, harmless).
- `destroy()` is idempotent, so a host may call it defensively.
- Static sites that navigate by full page loads discard the instance; no contract applies to them.

## History state (§12.3.1)

The CMS **never writes to `history.state`**. Every CMS `pushState`/`replaceState` passes the current `history.state` value through unchanged. The CMS reads, merges, replaces or reserves **no key** in `history.state` (including `__cmsCatalogueV1` or `cmsDialog`) and never calls `history.back()`, `forward()` or `go()`. The only reserved names in this contract are the five query parameters above.

## Reserve space for the catalogue (layout shift)

The catalogue grows from one line of fallback text to a full page of cards. Content below it jumps unless the host reserves the space. The CMS's own elements do not shift; the host's sections below do.

Recommended pattern (used by both demo sites):

1. Give the container the class `is-loading` in the HTML: `<section id="catalogue" class="cms-root is-loading">`.
2. In host CSS: `.is-loading { min-height: 100vh; }` for the container, and in a `<noscript>` block `.cms-root.is-loading { min-height: 0; }` so visitors without JavaScript see no gap.
3. In the host script, remove the class on the container's `cms:ready` and `cms:error` events, and after a timeout (the demo sites use 20 s) in case the module never loads.

Measured on the demo site at the P4 profile: layout shift 0.86 without this (visitor jumps to `#catalogue` before load) and 0 with it.

## Product cards in the page

`Show more` adds one page of cards at a time, up to about 100 cards in total (`MAX_CARDS_IN_DOM` in `cms/src/ui/cards.js`; 96 with the default page size of 24). Beyond that the button is hidden and visitors narrow the list with search, category or availability. The result count still shows the full number of matching products.

## Adding another site (§15.5)

To add a third site without touching `cms/src`: copy an existing site folder; edit `config/site.config.json` (name, theme, `paths.data`); generate data with `node tools/gen-data.mjs --site <name>` (or an equivalent that produces a valid snapshot); run `npm run vendor`; run `npm run validate -- sites/<name>` and the parameterised smoke test over `sites/*`. Serve locally with `npm run serve -- <siteDir>` (site root at `/`, as in production).

**Step 8.3 finding (recorded):** `tools/gen-data.mjs --site <name>` currently accepts only the two built-in names (`sunrise-kirana`, `shree-stationery`). For a new site, generate a valid snapshot with the count/out mode instead, e.g. `node tools/gen-data.mjs --count 60 --out sites/<name> --seed <name>` (the site must already have `config/site.config.json`), then vendor and validate as above. No `cms/src` change is required; the gap is in the generator CLI's site-name allowlist.

## Publishing to a GitHub Pages repo

`tools/publish-pages.mjs` copies a built site folder from this repo into a **separate** local clone of your GitHub Pages repo. It never runs git in the target and never pushes; it prints the `git add`/`git commit`/`git push` commands for you to run in the target repo.

**Dry-run first (rule):** always run with `--dry-run` first and review what would be copied/deleted/kept, then run the real publish.

```sh
# 1) Preview (writes nothing)
node tools/publish-pages.mjs --site sunrise-kirana --target /path/to/yourname.github.io --dry-run

# 2) Publish (copies only changed managed files; prunes stale hashed data/cms files)
node tools/publish-pages.mjs --site sunrise-kirana --target /path/to/yourname.github.io
```

Options: `--prune-images` also deletes `img/*.webp` files in the target whose image id is not referenced by the site's catalogue (without it, unreferenced images are kept and listed). The tool refuses unsafe targets (no `.git`, the repo itself/inside it, or the site folder) and never touches `.git`, `CNAME`, `README*`, or `.github/`.

**Stale-banner reminder:** the "Stock information may be out of date" banner appears when `lastSyncAt` is older than 36 hours. Regenerate the data with a fresh `lastSyncAt` before publishing, e.g.:

```sh
node tools/gen-data.mjs --site sunrise-kirana --last-sync-at 2026-12-19T18:45:58+05:30
```

(Use the current local time with offset. Then rebuild/vendor/validate as usual before publishing.)
