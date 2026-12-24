# State machine invariants

The implicit rules of phi's state machines, written down and checked (brook 12-09, refactor phase 5). Each is
checked by a model-based fast-check test against the real code (`fc.commands` or generated sequences) within the
stated bounds, or by TLC on a TLA+ spec. A counterexample becomes a failing test plus a fix PR.

| Machine | Invariant | Bound | Check | Result |
|---|---|---|---|---|
| Phone -> Mac prompt delivery (hub) | D1 exactly once per cid, under retries, snapshots and polls | 20 steps, 60 runs, last 200 cids per session | `tests/remote/hub/flow-prompt-delivery-model.test.mjs` | holds |
| | D2 per session, Pi gets prompts in first-send order | same | same | holds |
| | D3 nothing lost while the hub runs | same | same | holds |
| Phone page live sync | R1 converges, ResumeConverges, R2 view still | TLC full state space | `spec/PhoneSync.tla` | holds (each guard needed) |
| Release switch (`scripts/release.mjs`) | S1 live always passed its check | 8 commits x 3 ticks, 120 runs | `tests/scripts/flow-release-model.test.mjs` | holds |
| | S2 a red sha is checked once while main sits on it | same | same | holds |
| | S3 a rollback sticks until main moves | one case | same | **counterexample, fixed #186** |
| | S4 live.previous = the last release whose watch passed | same | same | holds |
| | S6 a rolled-back release is never a rollback target | same | same | holds |
| 4u intake | I1 at most one open item per source+key | 25 steps, 150 runs | `phi-personal:tests/foryou/flow-intake-model.test.mjs` | **counterexample, fixed #185** |
| | I2 add on an open key updates it, same id | same | same | holds |
| | I3 resolve closes; the next add is a new id | same | same | holds |
| | I4 restore never makes a second open item on a key | same | same | fixed #185 |
| Nightly ratchet | R1 floors only go up (raise never lowers; lowering needs a dated reset) | 300 runs | `tests/scripts/flow-ratchet-props.test.mjs` | holds |
| | R2 known failures only shrink | same | same | holds |
| | R3 a raised config passes its own check | same | same | holds |
| | Q1 a quarantined file leaves after exactly 3 green nights in a row; a bad night resets the count | 8 nights, 100 runs | same | holds |
| Background jobs + check clock | J1 the list = started and not ended; an end wakes once; a question once per text | 30 steps, 300 runs | `phi-personal:tests/core/flow-check-clock-model.test.mjs` | holds |
| | J2 checks only while something is open, at 30 then 60 min, then only when the agent picks; none while held | same | same | holds |
| Session reload | L1 a reload keeps the check schedule (no check repeated or skipped) | same | same | holds (needs sources added before `session()`, as background/index.ts does) |
| | L2 one running timer per name after any reloads | 20 starts | same | holds |

## Counterexamples

- **4u restore duplicate (I1).** add k, resolve k, add k again, restore the first item: two open items on one intake
  key. `restoreItem` reopened any closed item. Fix: an intake item is not restored while its key has an open item.
- **Rollback undone (S3).** `release.mjs --rollback` flipped live back but remembered nothing; the next `--follow` tick
  (2 min) saw origin/main != live and flipped the bad sha back. Fix: kv `release-held` = the sha left; `--follow`
  skips it until main moves.
- **Wide char overflow** (phase 4, not a state machine): `wordCut("中", 1)` returned 2 columns.

## Not covered

- Delivery across a hub restart: the cid memory is lost; Pi's own cid check is the backstop, not modelled here.
