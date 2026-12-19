# Device checklist (manual, Phase 7/8)

**Status: PENDING USER EXECUTION. No result is fabricated.**

This checklist covers the real low-end Android run required by Architecture.md 14.2/14.4. The agent cannot run it.

## Target
- Real low-end Android device (record exact model, Android version, browser/version).
- Compare with P6 profile results in `docs/perf-results.md` (P6 = CPU 6x, Slow 4G). A result worse than 1.5× P6 triggers the 14.5 review.

## Steps (record outcome for each)
- [ ] Device/browser recorded: __________________
- [ ] Serve a demo site root at `/` (e.g. `npm run serve -- sites/sunrise-kirana`) and open on device over LAN.
- [ ] s500 (seed demo) loads: first cards visible, no console errors.
- [ ] s10000 (generate into build/ then serve): loads, search works, filter works.
- [ ] Record perceived mount-to-first-cards time (cold cache): ____ s
- [ ] Record search responsiveness (type a query): ____
- [ ] Record scroll/render jank observations: ____
- [ ] Record any layout shift / image placeholder issues: ____
- [ ] Screenshot/evidence path: ____

## Result
- Executed by: __________  Date: __________
- Verdict vs P6 (within 1.5× / worse / not measured): __________
- Notes: __________
