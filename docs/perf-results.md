# Performance results (Phase 7)

**Measured, not assumed.** This file records measured runs from `node tools/perf-run.mjs` (`npm run test:perf`). It is **not** a pass/fail gate (misses are findings; no fallback/D-16 applied without user approval — 14.5). The architect's probe figures in Architecture.md 6.15 are not results.

## Environment

- Date: 2026-12-19T04:22:39.824Z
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
| parse ms | P4 | 30 | 3.3 | 3.5 | 3, 2.8, 3.5, 3.5, 3.3 |
| parse ms | P6 | 45 | 4.3 | 6.4 | 4.1, 4.2, 5.2, 4.3, 6.4 |
| index ms | P4 | 150 | 87.8 | 105.9 | 91.5, 87.8, 105.9, 75.2, 83.2 |
| index ms | P6 | 225 | 142.4 | 185.9 | 110.7, 121.8, 148.9, 185.9, 142.4 |
| index longest task ms | P4 | 100 | 153 | 185 | 169, 153, 185, 140, 148 |
| index longest task ms | P6 | 100 | 244 | 367 | 210, 224, 250, 367, 244 |
| render ms | P4 | 100 | 53 | 64.6 | 61.3, 53, 64.6, 50.6, 50.8 |
| render ms | P6 | 150 | 79.6 | 159.8 | 78.3, 81.3, 79.3, 159.8, 79.6 |
| e2e ms | P4 | 3000 | 809.9 | 843.7 | 818, 809.9, 843.7, 798, 809.3 |
| e2e ms | P6 | 4500 | 929.1 | 1046.9 | 860.1, 929.1, 901.3, 1046.9, 953.9 |
| cls | P4 | 0.01 | 0.14 | 0.14 | 0.14, 0.14, 0.14, 0.14, 0.14 |
| cls | P6 | 0.01 | 0.14 | 0.14 | 0.14, 0.14, 0.14, 0.14, 0.14 |
| dom cards | P4 | 100 | 24 | 24 | 24, 24, 24, 24, 24 |
| dom cards | P6 | 100 | 24 | 24 | 24, 24, 24, 24, 24 |

### Search / filter benchmark (in-page, 5 runs)

| Metric | Target | Median | p90/p95 | Per-case medians (ms) |
| --- | ---: | ---: | ---: | --- |
| search median ms (20 queries) | 50 | 0 | p95=0.9 | 0, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0, 0, 0, 0.1 |
| filter median ms (12 changes) | 30 | 0.05 | p90=0.3 | 0, 0.1, 0, 0, 0, 0.4, 0.3, 0.3, 0, 0.1, 0, 0.3 |

<details><summary>Raw search/filter runs (ms)</summary>

Search raw runs (per run, per query):

- run 1: 0.9, 0.2, 0.1, 0, 0.1, 0.1, 0.1, 0.9, 0.2, 0.2, 0, 0.2, 0.1, 0.1, 0.1, 0, 0, 0.2, 0, 0
- run 2: 0, 0.1, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1
- run 3: 0, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0, 0, 0.1
- run 4: 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0, 0, 0.1, 0, 0.1, 0, 0, 0, 0, 0, 0
- run 5: 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0, 0, 0, 0.1

Filter raw runs (per run, per change):

- run 1: 0, 0.1, 0, 0.1, 0.1, 0.3, 0.4, 0.3, 0.1, 0.1, 0, 0.4
- run 2: 0.1, 0.1, 0, 0, 0, 0.4, 0.4, 0.4, 0, 0.1, 0, 0.4
- run 3: 0.1, 0, 0, 0, 0, 0.4, 0.3, 0.4, 0, 0, 0.1, 0.3
- run 4: 0, 0.2, 0, 0, 0, 0.3, 0.3, 0.3, 0.1, 0.1, 0, 0.3
- run 5: 0, 0.1, 0, 0, 0, 0.4, 0.3, 0.3, 0, 0.1, 0, 0.3

</details>

## Dataset s5000

### Transfer sizes (gzip, CDP encodedDataLength, P4 runs)

| Metric | Target | Median | Raw runs |
| --- | ---: | ---: | --- |
| catalogue gzip B | 500000 | 133683 | 133683, 133683, 133683, 133683, 133683 |
| stock gzip B | 100000 | 32829 | 32829, 32829, 32829, 32829, 32829 |

### Mount timings / CLS / DOM (P4 and P6, 5 runs each)

| Metric | Profile | Target | Median | p90 | Raw runs |
| --- | --- | ---: | ---: | ---: | --- |
| parse ms | P4 | 150 | 28.7 | 29.4 | 29.4, 27.3, 28, 29, 28.7 |
| parse ms | P6 | 225 | 44.5 | 45.6 | 43, 43.1, 45.6, 44.7, 44.5 |
| index ms | P4 | 600 | 357.6 | 430.8 | 345.5, 430.8, 387.8, 341.2, 357.6 |
| index ms | P6 | 900 | 517.6 | 523.5 | 482.3, 517.6, 518.6, 523.5, 515.8 |
| index longest task ms | P4 | 100 | 180 | 248 | 193, 248, 175, 174, 180 |
| index longest task ms | P6 | 100 | 277 | 295 | 277, 269, 295, 285, 263 |
| render ms | P4 | 100 | 83.5 | 102.2 | 83, 102.2, 82.9, 83.5, 95.1 |
| render ms | P6 | 150 | 132.9 | 138.9 | 133.4, 138.9, 129.7, 132.9, 132.7 |
| e2e ms | P4 | 5000 | 1917.3 | 1989 | 1886.3, 1989, 1917.3, 1926.3, 1890.7 |
| e2e ms | P6 | 7500 | 2151.1 | 2182.5 | 2114.1, 2140.2, 2182.5, 2168.5, 2151.1 |
| cls | P4 | 0.01 | 0.14 | 0.14 | 0.14, 0.14, 0.14, 0.14, 0.14 |
| cls | P6 | 0.01 | 0.14 | 0.14 | 0.14, 0.14, 0.14, 0.14, 0.14 |
| dom cards | P4 | 100 | 24 | 24 | 24, 24, 24, 24, 24 |
| dom cards | P6 | 100 | 24 | 24 | 24, 24, 24, 24, 24 |

### Search / filter benchmark (in-page, 5 runs)

| Metric | Target | Median | p90/p95 | Per-case medians (ms) |
| --- | ---: | ---: | ---: | --- |
| search median ms (20 queries) | 100 | 0.1 | p95=1.5 | 0.1, 0.2, 0.2, 0.1, 0.1, 0.1, 0.1, 0.2, 0.1, 0.2, 0.1, 0.1, 0.1, 0.1, 0, 0.1, 0.1, 0.1, 0.1, 0.1 |
| filter median ms (12 changes) | 60 | 0.9 | p90=5.9 | 0.9, 1, 0.2, 0.1, 0.1, 5.9, 5.7, 5.8, 0.1, 0.9, 0.2, 5.9 |

<details><summary>Raw search/filter runs (ms)</summary>

Search raw runs (per run, per query):

- run 1: 1.5, 1.4, 0.5, 0.3, 0.3, 0.3, 0.4, 2.2, 0.5, 0.8, 0.2, 0.8, 0.3, 0.8, 0.1, 0.1, 0, 0.2, 0.1, 0.1
- run 2: 0.1, 0.3, 0, 0.1, 0.1, 0.1, 0.2, 0.2, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0, 0.1, 0.1, 0.1, 0.1, 0.1
- run 3: 0.1, 0.2, 0.2, 0, 0.1, 0.1, 0.1, 0.2, 0.1, 0.2, 0.1, 0.1, 0, 0.1, 0.1, 0, 0, 0.1, 0.1, 0
- run 4: 0.1, 0.2, 0.2, 0.1, 0.1, 0.1, 0.1, 0.3, 0.1, 0.2, 0, 0.2, 0, 0.1, 0, 0.1, 0.1, 0.1, 0.1, 0.1
- run 5: 0.2, 0.2, 0.1, 0.1, 0.1, 0.1, 0, 0.2, 0.2, 0, 0.1, 0.1, 0.1, 0.1, 0, 0.1, 0.1, 0, 0.1, 0.1

Filter raw runs (per run, per change):

- run 1: 1.5, 1.2, 0.4, 0.2, 0, 6.5, 5.7, 6, 0.2, 0.9, 0.1, 5.9
- run 2: 0.9, 1, 0.2, 0, 0.1, 6, 5.7, 5.7, 0.1, 0.9, 0.2, 5.7
- run 3: 1, 1, 0.2, 0.1, 0.1, 5.9, 5.6, 5.9, 0, 0.9, 0.2, 5.8
- run 4: 0.9, 1, 0.1, 0.1, 0.1, 5.7, 5.7, 5.8, 0.1, 0.9, 1.9, 6.1
- run 5: 0.9, 1, 0.1, 0.1, 0.1, 5.7, 6.1, 5.7, 0.2, 0.9, 0.1, 6

</details>

## Dataset s10000

### Transfer sizes (gzip, CDP encodedDataLength, P4 runs)

| Metric | Target | Median | Raw runs |
| --- | ---: | ---: | --- |
| catalogue gzip B | 1000000 | 266725 | 266725, 266725, 266725, 266725, 266725 |
| stock gzip B | 150000 | 65062 | 65062, 65062, 65062, 65062, 65062 |

### Mount timings / CLS / DOM (P4 and P6, 5 runs each)

| Metric | Profile | Target | Median | p90 | Raw runs |
| --- | --- | ---: | ---: | ---: | --- |
| parse ms | P4 | 300 | 57 | 81 | 56.7, 81, 62.3, 57, 55.8 |
| parse ms | P6 | 450 | 89.1 | 128.1 | 90.6, 128.1, 88.1, 86.5, 89.1 |
| index ms | P4 | 1200 | 781.3 | 848 | 756.2, 781.3, 765.3, 848, 812.4 |
| index ms | P6 | 1800 | 1074.2 | 1121.6 | 1121.6, 1113.1, 1074.2, 1012.7, 1046.5 |
| index longest task ms | P4 | 100 | 328 | 472 | 348, 328, 472, 300, 264 |
| index longest task ms | P6 | 100 | 485 | 544 | 488, 544, 485, 476, 468 |
| render ms | P4 | 100 | 152.8 | 211.3 | 152.8, 158.5, 211.3, 133.3, 131.3 |
| render ms | P6 | 150 | 269.6 | 284.6 | 280, 284.6, 269.6, 247.8, 210.7 |
| e2e ms | P4 | 7000 | 3287.9 | 3382.4 | 3267.8, 3304.7, 3382.4, 3287.9, 3282.5 |
| e2e ms | P6 | 10500 | 3754 | 3930 | 3827.9, 3930, 3754, 3670.1, 3685.2 |
| cls | P4 | 0.01 | 0.14 | 0.14 | 0.14, 0.14, 0.14, 0.14, 0.14 |
| cls | P6 | 0.01 | 0.14 | 0.14 | 0.14, 0.14, 0.14, 0.14, 0.14 |
| dom cards | P4 | 100 | 24 | 24 | 24, 24, 24, 24, 24 |
| dom cards | P6 | 100 | 24 | 24 | 24, 24, 24, 24, 24 |

### Search / filter benchmark (in-page, 5 runs)

| Metric | Target | Median | p90/p95 | Per-case medians (ms) |
| --- | ---: | ---: | ---: | --- |
| search median ms (20 queries) | 150 | 0.2 | p95=3.5 | 0.3, 0.5, 0.2, 0.2, 0.1, 0.2, 0.2, 0.7, 0.2, 0.2, 0.1, 0.3, 0.1, 0.1, 0.1, 0.1, 0.2, 0.1, 0.2, 0.1 |
| filter median ms (12 changes) | 100 | 2.25 | p90=14.6 | 2.3, 2.4, 0.2, 0.1, 0.2, 14.6, 14.8, 14.5, 0.2, 2.2, 0.2, 14.5 |

<details><summary>Raw search/filter runs (ms)</summary>

Search raw runs (per run, per query):

- run 1: 3, 3.2, 0.7, 0.6, 0.7, 0.9, 0.9, 4.6, 0.9, 1.3, 0.5, 1.5, 0.3, 1.3, 0.2, 0.3, 0.2, 0.3, 0.2, 0.1
- run 2: 0.6, 0.5, 0.3, 0.2, 0.2, 0.2, 0.3, 0.9, 0.2, 0.3, 0.1, 0.3, 0.4, 0.1, 0, 0.1, 0.1, 0.1, 0.2, 0.1
- run 3: 0.3, 0.3, 0.2, 0.2, 0.1, 0.2, 0.1, 0.7, 0.1, 0.2, 0, 0.2, 0.1, 0.1, 0.1, 0.1, 0, 0.1, 0.2, 0.1
- run 4: 0.2, 0.5, 0.2, 0.1, 0.1, 0.2, 0.2, 0.7, 0.1, 0.2, 0.1, 0.1, 0.1, 0, 0.1, 0.1, 0.2, 3.5, 0.2, 0.1
- run 5: 0.2, 0.4, 0.2, 0.1, 0.1, 0.2, 0.2, 0.6, 0.2, 0.1, 0.1, 0.3, 0.1, 0, 0.2, 0, 0.2, 0.1, 0.1, 0

Filter raw runs (per run, per change):

- run 1: 3.1, 2.8, 0.5, 0.3, 0.4, 15.6, 15.1, 15.1, 0.3, 2.7, 0.3, 16.1
- run 2: 2.3, 2.4, 0.2, 0.1, 0.2, 14.6, 14.6, 14.4, 0.2, 2.2, 0.1, 14.5
- run 3: 2.1, 2.2, 0.2, 0.1, 0.2, 14.4, 14.8, 14.9, 0.3, 2.2, 0.2, 15.4
- run 4: 2.4, 2.5, 0.1, 0.2, 0.1, 14.6, 14.8, 14.5, 0.2, 2.1, 0.2, 14.3
- run 5: 2.3, 2.2, 0.1, 0.1, 0.2, 15.5, 14.3, 14.1, 0.2, 2.2, 0.2, 14.3

</details>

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
| parse ms (P4) | 500 | 3.3 | 30 | yes |  |
| parse ms (P6 <=1.5x) | 500 | 4.3 | 45 | yes |  |
| index ms (P4) | 500 | 87.8 | 150 | yes |  |
| index longest task ms (P4) | 500 | 153 | 100 | **NO** |  |
| index ms (P6 <=1.5x) | 500 | 142.4 | 225 | yes |  |
| render ms (P4) | 500 | 53 | 100 | yes |  |
| render ms (P6 <=1.5x) | 500 | 79.6 | 150 | yes |  |
| e2e ms (P4) | 500 | 809.9 | 3000 | yes |  |
| e2e ms (P6 <=1.5x) | 500 | 929.1 | 4500 | yes |  |
| cls (P4) | 500 | 0.14 | 0.01 | **NO** |  |
| dom cards (P4) | 500 | 24 | 100 | yes |  |
| search median ms | 500 | 0 | 50 | yes | in-page benchmark |
| search p95 ms | 500 | 0.9 | 100 | yes | in-page benchmark |
| filter median ms | 500 | 0.05 | 30 | yes | in-page benchmark |
| catalogue gzip B | 5000 | 133683 | 500000 | yes | P4 transfer |
| stock gzip B | 5000 | 32829 | 100000 | yes | P4 transfer |
| parse ms (P4) | 5000 | 28.7 | 150 | yes |  |
| parse ms (P6 <=1.5x) | 5000 | 44.5 | 225 | yes |  |
| index ms (P4) | 5000 | 357.6 | 600 | yes |  |
| index longest task ms (P4) | 5000 | 180 | 100 | **NO** |  |
| index ms (P6 <=1.5x) | 5000 | 517.6 | 900 | yes |  |
| render ms (P4) | 5000 | 83.5 | 100 | yes |  |
| render ms (P6 <=1.5x) | 5000 | 132.9 | 150 | yes |  |
| e2e ms (P4) | 5000 | 1917.3 | 5000 | yes |  |
| e2e ms (P6 <=1.5x) | 5000 | 2151.1 | 7500 | yes |  |
| cls (P4) | 5000 | 0.14 | 0.01 | **NO** |  |
| dom cards (P4) | 5000 | 24 | 100 | yes |  |
| search median ms | 5000 | 0.1 | 100 | yes | in-page benchmark |
| search p95 ms | 5000 | 1.5 | 200 | yes | in-page benchmark |
| filter median ms | 5000 | 0.9 | 60 | yes | in-page benchmark |
| catalogue gzip B | 10000 | 266725 | 1000000 | yes | P4 transfer |
| stock gzip B | 10000 | 65062 | 150000 | yes | P4 transfer |
| parse ms (P4) | 10000 | 57 | 300 | yes |  |
| parse ms (P6 <=1.5x) | 10000 | 89.1 | 450 | yes |  |
| index ms (P4) | 10000 | 781.3 | 1200 | yes |  |
| index longest task ms (P4) | 10000 | 328 | 100 | **NO** |  |
| index ms (P6 <=1.5x) | 10000 | 1074.2 | 1800 | yes |  |
| render ms (P4) | 10000 | 152.8 | 100 | **NO** |  |
| render ms (P6 <=1.5x) | 10000 | 269.6 | 150 | **NO** |  |
| e2e ms (P4) | 10000 | 3287.9 | 7000 | yes |  |
| e2e ms (P6 <=1.5x) | 10000 | 3754 | 10500 | yes |  |
| cls (P4) | 10000 | 0.14 | 0.01 | **NO** |  |
| dom cards (P4) | 10000 | 24 | 100 | yes |  |
| search median ms | 10000 | 0.2 | 150 | yes | in-page benchmark |
| search p95 ms | 10000 | 3.5 | 300 | yes | in-page benchmark |
| filter median ms | 10000 | 2.25 | 100 | yes | in-page benchmark |
| payload gzip B | all | 68987 | 60000 | **NO** | cms/dist total (target 60k, hard 80k) |

## Misses / findings (honest)

- **index longest task ms (P4)** (s500): actual 153 vs target 100.
- **cls (P4)** (s500): actual 0.14 vs target 0.01.
- **index longest task ms (P4)** (s5000): actual 180 vs target 100.
- **cls (P4)** (s5000): actual 0.14 vs target 0.01.
- **index longest task ms (P4)** (s10000): actual 328 vs target 100.
- **render ms (P4)** (s10000): actual 152.8 vs target 100.
- **render ms (P6 <=1.5x)** (s10000): actual 269.6 vs target 150.
- **cls (P4)** (s10000): actual 0.14 vs target 0.01.
- **payload gzip B** (sall): actual 68987 vs target 60000. cms/dist total (target 60k, hard 80k)

Notes:
- Index longest task exceeds 100 ms on P4 for all measured sizes (chunked index build exists but measured long tasks still exceed the 100 ms budget).
- CLS is 0.14 on the measured mount (target <=0.01). Images reserve square boxes (CSS aspect-ratio) but layout shift is still observed; cause not fully isolated in this run (font/render settling is possible). Reported, not hidden.
- s10000 initial render is 152.8 ms P4 / 269.6 ms P6 (target 100 / 150).
- CMS dist payload gzip total is 68987 B (over 60k target, under 80k hard limit). `minisearch.js` dominates.
- No fallback (D-16) implemented; no ranking/config tuning applied.

## What was NOT measured

- Real low-end Android device (manual, `docs/device-checklist.md`) — **pending user**.
- Real GitHub Pages / custom-domain deployment checks including publication visibility (manual, `docs/deploy-check.md`) — **pending user** (checklist written in step 7.5).
- T-PERF-INDEX "longest task" measured via Long Tasks API in-page; no CDP trace capture. This is a measurement, but less detailed than a trace.
- Service-worker/offline behaviour (out of scope / not implemented).
- Browser matrix beyond installed Chromium (manual).
- Network variability beyond the fixed P4/P6 CDP profiles; no real-device network.

## Raw data

- Raw JSON (not committed, generated under build/): `build/perf/perf-runs.json`, `build/perf/perf-summary.json`.
- Regenerate: `npm run test:perf` (takes several minutes; writes build/perf/*).