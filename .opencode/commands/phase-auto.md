---
description: Run every remaining step of phase N unattended, committing after each step
---

Phase $1, unattended. Follow "Automation override" in AGENTS.md. Nobody will answer questions during this run, and you may be interrupted at any time: re-running this command resumes from the commits, so never rely on memory of earlier steps.

State from the tool (not from memory):

!`node tools/commit-step.mjs status $1`

1. If the state shows `previous phase verified ... NO` and the phase number is 3 or higher, stop: reply `PHASE $1: NOT STARTED, run /phase-verify <previous phase> first.` and do nothing else.
2. Read `docs/PROGRESS.md`. Read the phase $1 section of `Instructions.md`. List its steps in order. The steps to run are all steps that do not show `done` in the state above, starting with any that show `BLOCKED`.
3. For each step, in order, do the full cycle of `/phase-run`: re-read `docs/PROGRESS.md` and the step text with only the `Architecture.md` sections it cites; implement the step only; run `npm test`, `npm run lint:source`, `npm run lint:css`; fix (two attempts per failure); update `docs/PROGRESS.md`; run `node tools/commit-step.mjs commit <id> "<short title>" "<assumptions, deviations, open questions, or none>"`. Then print one line `STEP <id>: DONE` and go straight to the next step without waiting.
4. If a step cannot be finished (BLOCKED conditions in AGENTS.md, a tool refusal that persists after one retry), update `docs/PROGRESS.md`, run `node tools/commit-step.mjs blocked <id> "<reason>" "<details>"`, and stop the whole run. Do not start later steps.
5. After the last step is committed, do not start another phase and do not run verification. Your whole reply must end with exactly these lines:

PHASE $1 STEPS: COMPLETE or STOPPED AT <id>
Committed steps: <ids>
Tests: <n pass, n fail>
Deviations from Architecture.md: none, or section ids
Assumptions: none, or A-nn list
Open questions: none, or list
Next: /phase-verify $1 (new session), or the reason the run stopped
