# Goal

Phi is Pi set up the way brook works every day: on the Mac and on the phone.

## What it is for

1. **Pi, with the missing everyday pieces.** Web research, subagents, background jobs, plans, questions, computer use, a better editor and footer. Each one is a normal Pi extension that can be turned off.
2. **One session, any screen.** The same live Pi session on the Mac terminal, the iPhone and the iPad. Same items, same state; only width differs.
3. **Proactive help (4u).** Phi watches brook's chats and mail, keeps one short list of what needs him, prepares the next step, and never sends anything outbound on its own.
4. **Many sessions that work together.** Sessions talk to each other (`chat`), hand work over, and only bring real decisions to brook.
5. **Models that just work.** One routing rule picks the model and login (Claude and Codex subscriptions); a failure moves on instead of stopping.

## What it is not

- Not a fork of Pi. Pi's own behavior stays unchanged unless brook asks.
- Not a broad agent platform. A feature belongs only if it solves a recurring need and is worth its prompt, latency and maintenance cost.
- Not autonomous outbound. Drafts yes; sending is brook's.

## Principles

| Principle | Means | Enforced by |
|---|---|---|
| Simple is greatest | Smallest change that works; delete before adding | review; [code_quality.md](code_quality.md) numbers |
| Native-Pi parity | Use Pi's extension API; look and act like Pi | provider tests (`phi-personal:tests/background/flow-codex-align.test.mjs`) |
| One writer | Every data file has one owning source file | `tests/flow-one-owner.test.mjs` |
| Phone = Mac | Every screen draws one ordered state; no screen filters on its own | `plugins/core/screen-state.ts`, `phi-personal:tests/remote/hub/flow-mac-phone-same-items.test.mjs` |
| Event-driven | Changes push through events, not polls | `onScreenChange`, `BACKGROUND_CHANGED` |
| Every model tested | Every model in the chain is pickable and answers a real prompt | `phi-personal:tests/account/flow-picker-has-chain.test.mjs`, `phi-personal:npm run smoke:live` |
| One batch, phone checked | One commit with its tests; check the phone before "done" | `npm run check` (nearest tests), deploy gate |

Behavior rules live in `tests/`, one comment per test. These docs explain; the tests decide.
