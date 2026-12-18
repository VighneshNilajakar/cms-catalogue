---
description: Independently verify a phase's exit conditions, write the report, tag if READY
---

Verify phase $1. Be an auditor, not the author: trust commands you ran now, not `docs/PROGRESS.md`. You may create or change only `docs/VERIFY-$1.md` (and add a line to the Phase log in `docs/PROGRESS.md`). Nobody will answer questions during this run.

State from the tool:

!`node tools/commit-step.mjs status $1`

Do this:

1. Read the phase $1 section of `Instructions.md`: steps, tests, acceptance, exit conditions. Read the AC rows of `Architecture.md` that the phase's acceptance cites.
2. Run, and record the numbers: `npm test`, `npm run lint:source`, `npm run lint:css`, plus every command the phase's tests and exit conditions list (for example `npm run validate -- sites/<name>` for each demo site, running a generator twice and comparing the outputs byte for byte). Use the path form `sites/<name>` for the validator.
3. Independent checks: every step of the phase has a `step(<id>)` commit (state above); `git status` is clean; `package.json` dependencies and `Architecture.md`/`Instructions.md` are unchanged since the previous phase tag (`git diff phase-<n-1>-ready..HEAD -- package.json package-lock.json Architecture.md Instructions.md`, ignoring the scripts block of `package.json`); no file under `build/` or `node_modules/` is tracked; for each AC the phase claims, a test that names it exists and passes (search the tests; do not accept a claim without one).
4. Write `docs/VERIFY-$1.md`: a table of every exit condition and acceptance item with PASS, FAIL or MANUAL and the evidence (command and key numbers); then Deviations from Architecture.md, Assumptions, Open questions, and Manual items for a person (real device, real deployment, a human looking at the product). MANUAL never blocks READY; FAIL always does. The last line of the file is exactly `PHASE $1: READY` or `PHASE $1: NOT READY`, and nothing follows it.
5. If READY: run `node tools/commit-step.mjs ready $1`. If NOT READY: run `node tools/commit-step.mjs blocked verify-$1 "phase $1 not ready" "<failing items>"`.

Your whole reply must end with exactly these lines:

PHASE $1: READY or NOT READY
Failing items: none, or list
Manual items: none, or list
Report: docs/VERIFY-$1.md
Tool line: <last line printed by the tool>
