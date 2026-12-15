# Docs ablation

2026-12-15. Do phi's docs help an agent work in this repo? Step 3 of the hub recipe `audit-docs`, run twice after the doc prune (#29-#33).

## Setup

- Opus 5.5 (medium thinking), 3 fresh isolated runs per condition per task, each in its own clone, HOME and agent dir; no extensions but the provider, no push, 45 min cap.
- Graded blind by gpt-6.3-astra on a 10-point rubric per task, plus hidden probe tests (a failed probe zeroes its rubric item).
- Rule written before any run: drop the larger text set unless its median beats the smaller one by 2+ points on some task.
- Conditions: A = global AGENTS.md + hub skills + repo docs; B = repo AGENTS.md, `docs/`, READMEs; C = a 3-line AGENTS.md, no `docs/` or READMEs.

## Round 1 (A, B, C; base 749f832)

| Task | A | B | C |
|---|---|---|---|
| `/rc status --json` | 8, 10, 10 (10) | 8, 8, 8 (8) | 10, 10, 10 (10) |
| release gate honours a hold file | 10, 10, 10 (10) | 10, 10, 10 (10) | 9, 9, 9 (9) |

The rule said keep A over B, drop B's docs. Confounded: C's AGENTS.md said "`npm run check` before a commit"; main's had lost that line (#31). No B run ran the check, so all left `plugins/remote/index.ts` over its line baseline. That one point decided both comparisons. #34 restored the line.

## Round 2 (B vs C, the check line in both)

| Task | B | C |
|---|---|---|
| session links follow a new session id (core + remote + hub) | 9, 9, 10 (9) | 9, 10, 9 (9) |
| false release rollback (fix #17 replayed at its parent 491be5cd, symptom only) | 10, 10, 10 (10) | 7, 8, 7 (7) |

All 12 runs ran the check. The rule says keep the docs (B +3 on the rollback task). Fragile: every C run fixed the root cause and lost points only on #17's exact message format, which no doc describes; probe-only, C's median is 9 and the rule would say drop.

## What the runs opened

- Docs were opened mostly to edit them (a CHANGELOG line, a `releases.md` row). Only `code_quality.md`, `data-model.md` and `tests/README.md` were read to inform code, 1-2 runs each.
- Skills: only `code/SKILL.md`, in 6 A runs. The global AGENTS.md was never opened.
- Never opened in any run: architecture, decisions, goal, mac-app, invariants, properties, otty-design, page-plugins, themes, tailscale, most folder READMEs. Two tasks per round cover two corners, so this is weak evidence elsewhere.

## Lesson

- On tasks of this size the docs neither clearly help nor hurt; one root instruction (run the check) mattered more than all the prose.
- Removing a line because "a check covers it" is wrong when agents never reach that check (the pre-commit hook needs a commit). Keep the instruction that makes the agent run it.
- Ablation at n=3 is too noisy to prune by. Prune in normal doc edits instead: text that is never opened and restates code goes.
