---
description: Implement ONE step, test it, record it and commit it
---

Step $1. Follow "Automation override" in AGENTS.md. Nobody will answer questions during this run.

State from the tool (not from memory):

!`node tools/commit-step.mjs status $1`

Do exactly this, in order:

1. Read `docs/PROGRESS.md`. Read step $1 in `Instructions.md` and only the `Architecture.md` sections it cites. If an earlier step of the same phase has no commit (see the state above), stop with BLOCKED and implement nothing.
2. Implement step $1 and nothing else. No new dependency. Do not touch protected files.
3. Run `npm test`, `npm run lint:source`, `npm run lint:css`. Fix failures. After two failed fix attempts on the same failure, go to the BLOCKED path.
4. Update `docs/PROGRESS.md` for step $1 (files, test count, assumptions, deviations, open questions, next step).
5. Run `node tools/commit-step.mjs commit $1 "<short title>" "<assumptions, deviations, open questions, or none>"`. If it refuses, fix the cause and run it once more. If it refuses again, go to the BLOCKED path.
6. BLOCKED path: update `docs/PROGRESS.md` with what failed and what you tried, then run `node tools/commit-step.mjs blocked $1 "<reason>" "<details>"`.

Your whole reply must end with exactly these lines and nothing after them:

STEP $1: DONE or BLOCKED
Commit: <last line printed by the tool>
Tests: <n pass, n fail>
Deviations from Architecture.md: none, or section ids
Assumptions: none, or A-nn list
Open questions: none, or list
