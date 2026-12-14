# spec/

`PhoneSync.tla`: the phone page's live updates and scroll as a TLA+ model (brook 11-27).

**Rules** (TLC checks each):
- **R1 Converges**: if brook stays on the page, it ends up showing the Mac's latest messages and status. No force-quit.
- **R1 ResumeConverges** (brook 11-30): every time brook comes back to the page (e.g. from WeChat), it catches up afterwards.
- **R2 ViewStill**: while brook reads higher up, new lines never move the view.

**Environment** (what iOS and networks do): freeze the page, lose a read mid-flight, leave the stream open but silent, and on return deliver the old link's close late (after the page already opened a new link).

**Guards** (design choices); each cfg turns one off and TLC prints the breaking sequence:

| cfg | guard off | breaks |
|---|---|---|
| `PhoneSync` | none | passes |
| `Today` | all (the code as of 11-27) | R2, and R1 |
| `NoTimeout` | a read that never answers is given up and resent | R1 (stuck until restart) |
| `NoFresh` | coming back always reads fresh, never waits on the old read | R1 |
| `NoWatchdog` | a stream silent past its pings is reopened | R1 |
| `NoOwnClose` | closing a link stops its own reconnects; a shared flag let the old link's late close reconnect and take the new link's socket (brook 11-30, back from WeChat) | R1 (dead until reopened) |
| `NoScroll` | follow comes from the scroll position, not the touch window | R2 (creep while reading) |

Run: `spec/tlc.sh [cfg]` (needs java and `~/.local/lib/tla2tools.jar`). `tests/core/flow-spec-phone-sync.test.mjs` runs them all.

## Trace

The phone page logs each step the model names as one diag line (`window.phiTraceLog`, last 50; `phiDiag()` sends the last 8 as `tr…`):

| event | page site | spec action |
|---|---|---|
| `Nudge` | `02-stream.ts` cursor event starts a read | Nudge |
| `Respond` | `08-sessions.ts` sync applied an answer | Respond |
| `Timeout` | `08-sessions.ts` a read passed its 10 s limit (`01-core-api.ts` apiRaw), resent | Timeout |
| `Wake` | `15-shell-ui.ts` visibilitychange to visible | Wake |
| `Reconnect` | `02-stream.ts` onopen after the stream was down | Reconnect |
| `Watchdog` | `02-stream.ts` direct stream silent > 12 s (hub pings every 5 s) | Watchdog |
| `ScrollUp`, `ToBottom` | not emitted yet (GuardScroll pending) | ScrollUp, ToBottom |

**GuardScroll: pending**, waiting for iPad diagnostics (the momentum-scroll cause is unconfirmed; a position-based follow broke other scroll tests under load). The page still uses the touch window.

No replay checker yet. Tests: `tests/remote/hub/flow-phone-sync-guards.test.mjs`.
