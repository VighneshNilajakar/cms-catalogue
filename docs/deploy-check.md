# Deploy checklist (manual, Phase 8)

**Status: PENDING USER EXECUTION. No result is fabricated.**

This checklist covers the real GitHub Pages / custom-domain verification required by Architecture.md 15.6 and 14.4. The build agent cannot reach a real GitHub Pages site.

## Deployment under test
- Repo/site: __________________  URL: __________________  Date: __________________

## 15.6 Manual checks (record observed result)
- [ ] Deploy one demo site as `<username>.github.io` (root). Page loads over HTTPS.
- [ ] config, manifest, data and images return 200.
- [ ] Manifest is revalidated on reload (record observed `Cache-Control` / ETag / 304 behaviour): __________________
- [ ] A deliberately stale manifest shows the banner (stale scenario).
- [ ] Opening a product adds only `cms-product` and keeps a host `#fragment`.
- [ ] Back and Forward behave per 12.4.
- [ ] After attaching a custom domain: same checks pass.

## Publication visibility checks (15.6, verification items — not established facts)
- [ ] (a) Publish a new snapshot and poll manifest + each new hashed file from a clean client. Record whether manifest can be seen before a new file and for how long an old manifest is still served: __________________
- [ ] (b) Confirm previous snapshot's files are still served while an old manifest is cached; confirm retaining one previous snapshot covers the observed window: __________________
- [ ] (c) With new manifest deliberately seen before a new file, confirm CMS recovers through 7.6 refetch or fails safely and keeps the previous snapshot on refresh: __________________

## Result
- Executed by: __________  Date: __________
- Pass/fail per item: __________
- Surprises (cache/visibility/order) reported to architect: __________
