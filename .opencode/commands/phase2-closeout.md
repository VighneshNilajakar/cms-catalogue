---
description: One-time close-out of Phase 2 (record, normalise line endings, commit)
---

Phase 2 close-out. Follow "Automation override" in AGENTS.md. Do NOT start Phase 3. The architecture test, the test scripts and `.gitattributes` were already replaced by the user's setup commit; do not rewrite them.

State from the tool:

!`node tools/commit-step.mjs status 2`

1. Run `npm test`, `npm run lint:source`, `npm run lint:css`. Record the counts.
2. Run `git add --renormalize .` then `git diff --cached --stat`. Record in `docs/PROGRESS.md` which tracked files (if any) changed line endings. Do not undo it.
3. Update `docs/PROGRESS.md`: step 2.12 done (`tests/unit/architecture.test.mjs` checks rules R1 to R7 on the syntax tree with self-tests; AD-27 for `ui/*` and `app.js` is checked in Phase 4 and 5, record that as a known gap); resolve open question Q2 (`Architecture.md` 15.4 wording is Revision 2.5); Phase 2 exit condition result with the real test count; Phase log entry; the Phase 2 AC map for AC-03, 04, 05, 06, 07, 08, 09, 11, 16, 17, 20, 22, 33 giving the test file and test names that cover each. Find them by searching `tests/`; if you cannot find a covering test for an AC, list it as a gap and do not claim it.
4. Run `node tools/commit-step.mjs commit phase2-closeout "Phase 2 record and line-ending normalisation" "<gaps, or none>"`.

Your whole reply must end with exactly these lines:

PHASE 2 CLOSE-OUT: DONE or BLOCKED
Tests: <n pass, n fail>
Line endings changed: none, or files
AC gaps: none, or list
Tool line: <last line printed by the tool>
