# Performance results (Phase 7)

**Measured, not assumed.** This file records measured runs from `node tools/perf-run.mjs` (`npm run test:perf`). It is **not** a pass/fail gate (misses are findings; no fallback/D-16 applied without user approval — 14.5). The architect's probe figures in Architecture.md 6.15 are not results.

> Rerun on 2026-12-20 after commit `c581018` (G7 fixes: host CLS reserve, load-stage yields, cached default order, 96-card cap), machine idle. Control check: parse ms at s500 P4 is 3.0 ms here, the same as the pre-fix run (3.3 ms), so the machine state is comparable. An earlier rerun on 2026-12-19 was taken on a loaded machine (parse 3-4x slower) and is discarded.

## Environment

- Date: 2026-12-20T18:27:57.600Z
- Node: v26.12.1
- Platform: win32 x64
- CPU: 11th Gen Intel(R) Core(TM) i5-1135G7 @ 2.40GHz (8 logical)
- RAM: 8 GB
- Chromium: 160.0.8195.19 (Playwright)
- Script: `node tools/perf-run.mjs` (outside `npm test` / commit gate)

## Method / settings (14.3)

- Chromium headless, mobile viewport 360x640. Fresh browser context per run (cold cache within context).
- P4: CDP `Network.emulateNetworkConditions` latency 150 ms, 1.6 Mbps down (1638400 bps), 750 kbps up (768000 bps), cellular4g; `Emulation.setCPUThrottlingRate` 4x.
- P6: same network; CPU throttling 6x.
- 5 runs per case. Nothing discarded. Medians and p90 reported (p95 for search per 14.2).
- Mount marks read from `performance.getEntriesByType("mark")` (the six 14.3 names only). Intervals: parse = data-fetched->parsed; index = parsed->index-ready; render = index-ready->first-render; e2e = mount-start->first-render.
- Download sizes: CDP `Network.loadingFinished.encodedDataLength` (gzip transfer). Served by mapped test server with gzip enabled (mirrors `serve.mjs` gzip; 14.3).
- Long tasks: `PerformanceObserver` type `longtask` (init script). Index-window longest task = max duration of long tasks overlapping parsed->index-ready.
- CLS: `PerformanceObserver` type `layout-shift` (excluding hadRecentInput), accumulated over mount + 300ms settle.
- DOM: `.cms-card` count after mount settled.
- Search/filter benchmark (14.3/7.3): in-page, imports `/cms/src/core/*` against the generated dataset (same build); 20 queries (1/2/3 tokens, accent, apostrophe, prefix, no-match) and 12 category/availability/sort changes, 5 runs. Unthrottled in-page (profile throttling applies to mount cases).
- Payload (T-PERF-PAYLOAD): sum of gzip sizes of `cms/dist` files.


## Dataset s500

### Transfer sizes (gzip, CDP encodedDataLength, P4 runs)

| Metric | Target | Median | Raw runs |
| --- | ---: | ---: | --- |
| catalogue gzip B | 60000 | 15164 | 15164, 15164, 15164, 15164, 15164 |
| stock gzip B | 20000 | 3635 | 3635, 3635, 3635, 3635, 3635 |

### Mount timings / CLS / DOM (P4 and P6, 5 runs each)

| Metric | Profile | Target | Median | p90 | Raw runs |
| --- | --- | ---: | ---: | ---: | --- |
| parse ms | P4 | 30 | 3 | 8 | 8, 3.9, 2.8, 2.8, 3 |
| parse ms | P6 | 45 | 4.8 | 6.5 | 4.8, 6.5, 4.7, 4.8, 3.9 |
| index ms | P4 | 150 | 105 | 118.5 | 115.1, 118.5, 105, 93.5, 93.4 |
| index ms | P6 | 225 | 140 | 168.5 | 141.2, 168.5, 129.6, 131.1, 140 |
| index longest task ms | P4 | 100 | 0 | 50 | 0, 50, 0, 0, 0 |
| index longest task ms | P6 | n/a | 58 | 78 | 58, 78, 0, 0, 58 |
| render ms | P4 | 100 | 52.7 | 60.8 | 54.4, 60.8, 52.7, 45.6, 45.4 |
| render ms | P6 | 150 | 75.4 | 119.4 | 75.4, 119.4, 74.5, 76.4, 74.6 |
| e2e ms | P4 | 3000 | 816.9 | 883.1 | 883.1, 882.1, 816.9, 805, 805.9 |
| e2e ms | P6 | 4500 | 894.6 | 1033.5 | 946.2, 1033.5, 876.6, 881.5, 894.6 |
| cls | P4 | 0.01 | 0 | 0 | 0, 0, 0, 0, 0 |
| cls | P6 | - | 0 | 0 | 0, 0, 0, 0, 0 |
| dom cards | P4 | 100 | 24 | 24 | 24, 24, 24, 24, 24 |
| dom cards | P6 | - | 24 | 24 | 24, 24, 24, 24, 24 |

### Search / filter benchmark (in-page, 5 runs)

| Metric | Target | Median | p90/p95 |
| --- | ---: | ---: | ---: |
| search median ms (20 queries) | 50 | 0 | p95=0.3 |
| filter median ms (12 changes) | 30 | 0 | p90=0.1 |

## Dataset s5000

### Transfer sizes (gzip, CDP encodedDataLength, P4 runs)

| Metric | Target | Median | Raw runs |
| --- | ---: | ---: | --- |
| catalogue gzip B | 500000 | 133683 | 133683, 133683, 133683, 133683, 133683 |
| stock gzip B | 100000 | 32829 | 32829, 32829, 32829, 32829, 32829 |

### Mount timings / CLS / DOM (P4 and P6, 5 runs each)

| Metric | Profile | Target | Median | p90 | Raw runs |
| --- | --- | ---: | ---: | ---: | --- |
| parse ms | P4 | 150 | 28.9 | 40.7 | 28.4, 26.4, 40.7, 28.9, 29.4 |
| parse ms | P6 | 225 | 52.5 | 67.6 | 52.5, 44.3, 67.6, 42.3, 54.2 |
| index ms | P4 | 600 | 404 | 415.3 | 415.3, 387.3, 405.6, 389.4, 404 |
| index ms | P6 | 900 | 631.7 | 702.4 | 654.8, 555.3, 631.7, 595.8, 702.4 |
| index longest task ms | P4 | 100 | 67 | 70 | 67, 67, 66, 64, 70 |
| index longest task ms | P6 | n/a | 115 | 140 | 140, 106, 115, 106, 126 |
| render ms | P4 | 100 | 51.1 | 52.9 | 51, 49.5, 51.1, 52.6, 52.9 |
| render ms | P6 | 150 | 100.1 | 107.3 | 81.1, 106.6, 100.1, 107.3, 83.1 |
| e2e ms | P4 | 5000 | 1903 | 1964.3 | 1949.7, 1873.9, 1964.3, 1881.3, 1903 |
| e2e ms | P6 | 7500 | 2245 | 2322.7 | 2245, 2174.8, 2306.5, 2204.7, 2322.7 |
| cls | P4 | 0.01 | 0 | 0 | 0, 0, 0, 0, 0 |
| cls | P6 | - | 0 | 0 | 0, 0, 0, 0, 0 |
| dom cards | P4 | 100 | 24 | 24 | 24, 24, 24, 24, 24 |
| dom cards | P6 | - | 24 | 24 | 24, 24, 24, 24, 24 |

### Search / filter benchmark (in-page, 5 runs)

| Metric | Target | Median | p90/p95 |
| --- | ---: | ---: | ---: |
| search median ms (20 queries) | 100 | 0.1 | p95=0.7 |
| filter median ms (12 changes) | 60 | 0.2 | p90=0.4 |

## Dataset s10000

### Transfer sizes (gzip, CDP encodedDataLength, P4 runs)

| Metric | Target | Median | Raw runs |
| --- | ---: | ---: | --- |
| catalogue gzip B | 1000000 | 266725 | 266725, 266725, 266725, 266725, 266725 |
| stock gzip B | 150000 | 65062 | 65062, 65062, 65062, 65062, 65062 |

### Mount timings / CLS / DOM (P4 and P6, 5 runs each)

| Metric | Profile | Target | Median | p90 | Raw runs |
| --- | --- | ---: | ---: | ---: | --- |
| parse ms | P4 | 300 | 54.3 | 93.9 | 54.3, 76, 93.9, 52.2, 52.6 |
| parse ms | P6 | 450 | 109.3 | 161.8 | 82.2, 136.6, 82.1, 109.3, 161.8 |
| index ms | P4 | 1200 | 820 | 865 | 820, 849.1, 865, 788.3, 786.3 |
| index ms | P6 | 1800 | 1459.3 | 1601.7 | 1082.6, 1139.5, 1459.3, 1572.1, 1601.7 |
| index longest task ms | P4 | 100 | 112 | 122 | 108, 122, 112, 117, 111 |
| index longest task ms | P6 | n/a | 235 | 315 | 176, 169, 298, 235, 315 |
| render ms | P4 | 100 | 51.7 | 64.2 | 51.7, 64.2, 51, 50.1, 54.4 |
| render ms | P6 | 150 | 100 | 162 | 84.4, 100, 84.8, 162, 103.5 |
| e2e ms | P4 | 7000 | 3197.1 | 3301.1 | 3197.1, 3269.9, 3301.1, 3130.4, 3170.3 |
| e2e ms | P6 | 10500 | 3916.2 | 4314.8 | 3554.8, 3671.9, 3916.2, 4222.4, 4314.8 |
| cls | P4 | 0.01 | 0 | 0 | 0, 0, 0, 0, 0 |
| cls | P6 | - | 0 | 0 | 0, 0, 0, 0, 0 |
| dom cards | P4 | 100 | 24 | 24 | 24, 24, 24, 24, 24 |
| dom cards | P6 | - | 24 | 24 | 24, 24, 24, 24, 24 |

### Search / filter benchmark (in-page, 5 runs)

| Metric | Target | Median | p90/p95 |
| --- | ---: | ---: | ---: |
| search median ms (20 queries) | 150 | 0.2 | p95=1.4 |
| filter median ms (12 changes) | 100 | 0.4 | p90=0.6 |

## CMS payload (T-PERF-PAYLOAD)

| File | Raw B | Gzip B |
| --- | ---: | ---: |
| FILES.sha256 | 2438 | 1285 |
| VERSION | 6 | 26 |
| app.js | 38715 | 9717 |
| cms.js | 4024 | 1368 |
| core/config.js | 11170 | 3070 |
| core/contract.js | 3786 | 1452 |
| core/dataset.js | 7375 | 2260 |
| core/format.js | 3484 | 1282 |
| core/freshness.js | 3558 | 1289 |
| core/guards.js | 9868 | 2752 |
| core/i18n.js | 3750 | 1464 |
| core/images.js | 2706 | 1029 |
| core/loader.js | 10151 | 3089 |
| core/query.js | 5394 | 1699 |
| core/search.js | 4134 | 1641 |
| core/state.js | 6468 | 2135 |
| i18n/.gitkeep | 0 | 20 |
| i18n/en.json | 1851 | 760 |
| styles/.gitkeep | 0 | 20 |
| styles/cms.css | 9716 | 2332 |
| ui/.gitkeep | 0 | 20 |
| ui/banner.js | 2829 | 920 |
| ui/cards.js | 5127 | 1775 |
| ui/controls.js | 9188 | 2835 |
| ui/dialog.js | 10541 | 3171 |
| ui/dom.js | 1097 | 493 |
| ui/errors.js | 4307 | 1416 |
| ui/shell.js | 1364 | 496 |
| vendor/minisearch/LICENSE.txt | 1051 | 629 |
| vendor/minisearch/PROVENANCE.json | 299 | 261 |
| vendor/minisearch/minisearch.js | 78014 | 18281 |
| **TOTAL** | **242411** | **68987** |

Target: <= 60000 B gzip (hard limit 80000 B). Measured: 68987 B gzip.

## Verdicts (reported; misses are findings)

| Metric | Count | Actual | Target | Pass | Note |
| --- | ---: | ---: | ---: | --- | --- |
| catalogue gzip B | 500 | 15164 | 60000 | yes | P4 transfer |
| stock gzip B | 500 | 3635 | 20000 | yes | P4 transfer |
| parse ms (P4) | 500 | 3 | 30 | yes |  |
| parse ms (P6 <=1.5x) | 500 | 4.8 | 45 | yes |  |
| index ms (P4) | 500 | 105 | 150 | yes |  |
| index longest task ms (P4) | 500 | 0 | 100 | yes |  |
| index ms (P6 <=1.5x) | 500 | 140 | 225 | yes |  |
| render ms (P4) | 500 | 52.7 | 100 | yes |  |
| render ms (P6 <=1.5x) | 500 | 75.4 | 150 | yes |  |
| e2e ms (P4) | 500 | 816.9 | 3000 | yes |  |
| e2e ms (P6 <=1.5x) | 500 | 894.6 | 4500 | yes |  |
| cls (P4) | 500 | 0 | 0 | yes |  |
| dom cards (P4) | 500 | 24 | 100 | yes |  |
| search median ms | 500 | 0 | 50 | yes | in-page benchmark |
| search p95 ms | 500 | 1 | 100 | yes | in-page benchmark |
| filter median ms | 500 | 0 | 30 | yes | in-page benchmark |
| catalogue gzip B | 5000 | 133683 | 500000 | yes | P4 transfer |
| stock gzip B | 5000 | 32829 | 100000 | yes | P4 transfer |
| parse ms (P4) | 5000 | 28.9 | 150 | yes |  |
| parse ms (P6 <=1.5x) | 5000 | 52.5 | 225 | yes |  |
| index ms (P4) | 5000 | 404 | 600 | yes |  |
| index longest task ms (P4) | 5000 | 67 | 100 | yes |  |
| index ms (P6 <=1.5x) | 5000 | 631.7 | 900 | yes |  |
| render ms (P4) | 5000 | 51.1 | 100 | yes |  |
| render ms (P6 <=1.5x) | 5000 | 100.1 | 150 | yes |  |
| e2e ms (P4) | 5000 | 1903 | 5000 | yes |  |
| e2e ms (P6 <=1.5x) | 5000 | 2245 | 7500 | yes |  |
| cls (P4) | 5000 | 0 | 0 | yes |  |
| dom cards (P4) | 5000 | 24 | 100 | yes |  |
| search median ms | 5000 | 0.1 | 100 | yes | in-page benchmark |
| search p95 ms | 5000 | 1.4 | 200 | yes | in-page benchmark |
| filter median ms | 5000 | 0.2 | 60 | yes | in-page benchmark |
| catalogue gzip B | 10000 | 266725 | 1000000 | yes | P4 transfer |
| stock gzip B | 10000 | 65062 | 150000 | yes | P4 transfer |
| parse ms (P4) | 10000 | 54.3 | 300 | yes |  |
| parse ms (P6 <=1.5x) | 10000 | 109.3 | 450 | yes |  |
| index ms (P4) | 10000 | 820 | 1200 | yes |  |
| index longest task ms (P4) | 10000 | 112 | 100 | **NO** |  |
| index ms (P6 <=1.5x) | 10000 | 1459.3 | 1800 | yes |  |
| render ms (P4) | 10000 | 51.7 | 100 | yes |  |
| render ms (P6 <=1.5x) | 10000 | 100 | 150 | yes |  |
| e2e ms (P4) | 10000 | 3197.1 | 7000 | yes |  |
| e2e ms (P6 <=1.5x) | 10000 | 3916.2 | 10500 | yes |  |
| cls (P4) | 10000 | 0 | 0 | yes |  |
| dom cards (P4) | 10000 | 24 | 100 | yes |  |
| search median ms | 10000 | 0.2 | 150 | yes | in-page benchmark |
| search p95 ms | 10000 | 2.6 | 300 | yes | in-page benchmark |
| filter median ms | 10000 | 0.4 | 100 | yes | in-page benchmark |
| payload gzip B | all | 70293 | 60000 | **NO** | cms/dist total (target 60k, hard 80k) |

## Misses / findings (honest)

- **index longest task ms (P4)** (s10000): actual 112 vs target 100.
- **payload gzip B** (sall): actual 70293 vs target 60000. cms/dist total (target 60k, hard 80k)

Notes:
- 2 misses of 51 measured rows. Before the G7 fixes the same harness reported 10 misses (CLS 0.14 at all sizes; longest task 153 / 180 / 328 ms; render 152.8 ms at s10000; payload).
- CLS is 0 at every size. The cause was host content below the catalogue moving when the cards appeared; the fix reserves the container's height while loading (`is-loading`, `docs/integration.md`). It is not an image-box or `aspect-ratio` change (B1 forbids `aspect-ratio`).
- Index longest task is within budget at s500 (no long task in the index window) and s5000 (67 ms), and 12 ms over at s10000 (112 ms; p90 122 ms). s10000 is the stress limit, not the target retailer size (about 60 to 500 products).
- The whole-page longest task (any time after mount) at s500 P4 is 89 to 134 ms in the raw runs. It is not in the index window and has no budget row; it is reported here for completeness.
- `index ms` now includes the default-order sort and the stage yields, and still passes its budget at every size.
- Payload: 70,293 B gzip against a 60,000 B target (hard limit 80,000 B). Accepted by the user at G7; `minisearch.js` is 18,281 B of it.
- Search and filter stay far inside budget at every size.
- No fallback (D-16) implemented; no ranking or config tuning applied.

## What was NOT measured

- Real low-end Android device (manual, `docs/device-checklist.md`) — **pending user**.
- Real GitHub Pages / custom-domain deployment checks including publication visibility (manual, `docs/deploy-check.md`) — **pending user**.
- T-PERF-DOM counts cards at mount only (24); the cap (96) is covered by `T-DOM-CAP` in `tests/browser/limits.test.mjs`.
- T-PERF-CLS observes load only, not a search.
- Long tasks use the Long Tasks API in-page; no CDP trace capture.
- Service-worker/offline behaviour (out of scope / not implemented).
- Browser matrix beyond installed Chromium (manual).
- Network variability beyond the fixed P4/P6 profiles.

## Raw data

- Raw JSON (not committed, generated under build/): `build/perf/perf-runs.json`, `build/perf/perf-summary.json`.
- Regenerate: `npm run test:perf` (takes several minutes; writes build/perf/*).
