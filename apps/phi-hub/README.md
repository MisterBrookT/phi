# phi-hub

The hub supervisor: process-compose runs `node ~/.phi/live/plugins/remote/hub/hub-service.ts`, which builds or finds this binary for
the live release (`plugins/remote/hub/rust-bin.ts`) and execs it, so no Node runtime stays resident (104 MB as Node, ~1 MB
here). It runs the hub in a Node worker (`hub-service.ts --worker`, with the heap flags) and, when `~/.phi/live` moves to
another release, hands over to a new worker with a gap under 2 s for the phone.

- Protocol, exits and arguments: the header of `src/main.rs`.
- A release whose supervisor code differs makes it exit; process-compose starts the new one. `scripts/hub-guard.mjs` (started by
  release.mjs for such a release) rolls back by itself if the hub then stays down 60 s.
- Tests: `tests/remote/hub/hub-handoff.test.mjs`, `hub-service.test.mjs` (through `tests/helpers/hub-supervisor.mjs`),
  `tests/scripts/hub-guard.test.mjs`, plus `cargo test`.
