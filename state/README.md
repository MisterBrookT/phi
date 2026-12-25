# state

The one system-wide event log: append-only `~/.phi/state/events/<kind>/<subject>.jsonl` (`$STATE_EVENTS` overrides). Python twin: mlkit `events.py`.

## How it is built

- `index.ts`: `emit`, `mirror`, `read`, `subjects`. One line per event: `{v, ts, id, host, kind, subject, event, source, ...}`.
- `agents.ts`: where an agent's time went (`npm run agents -- <name>`); prunes sessions > 30 days.

## Data flow

Writers: `plugins/remote/session/session-events.ts` (session events); in phi-personal `phi-personal:plugins/account` (accounts, usage, a session's `turn` and `account`), `phi-personal:plugins/foryou` (loop). Readers: `scripts/agents.mjs`, `phi-personal:plugins/account/usage.ts`. Tests: `state/index.test.mjs`, `tests/state/`.
