# Invariants and what they leave out

Rules that must hold in every order of events are checked with generated cases (fast-check) or a model checker (TLC), not
with examples. The test states its rules, limits and the bug behind it in its first lines, so nothing is listed here.

- Find them: `git grep -lE "fast-check|helpers/props" -- tests`, in phi and in phi-personal. The phone page's live sync is `spec/PhoneSync.tla`.
- Search deeper by hand: `PHI_FC_SEED` and `PHI_FC_RUNS` (`tests/helpers/props.mjs`).
- A counterexample becomes a failing test and a fix in the same PR.

## Not covered

- Prompt delivery: the hub keeps the last 200 message ids per session (`plugins/remote/hub/send-queue.ts`). A retry older than that relies on Pi's own check of the id, which no model covers.
- The Mac terminal: that no row jumps and nothing is fully redrawn needs a real Pi, so `tests/core/flow-tui-jitter.test.mjs` checks examples only.
- The check clock keeps its schedule over a reload only when its sources are added before `session()`; the model always adds them in that order.
