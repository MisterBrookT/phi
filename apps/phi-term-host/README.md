# phi-term-host

The terminal host: one pty shell per terminal tab, a 4 MB scrollback ring per tab, one WebSocket per attached page.
Its own process behind a unix socket (`~/.phi/term.sock`, mode 0600), so tabs outlive hub handoffs; the hub
(`plugins/remote/hub/term-proxy.ts`) is its one door and starts it on first use.

- Protocol and exits: the header of `src/main.rs`.
- Build: `plugins/remote/hub/rust-bin.ts` builds it with cargo on first use and in each release, cached as
  `~/.phi/bin/phi-term-host-<source hash>`. The hash is also the hub's `x-phi-host-code`: a host from an older release
  swaps itself out once no tab is open.
- Tests: `tests/remote/hub/flow-term-*`, `flow-term-sessions.test.mjs`, `tests/remote/web/flow-term*` (through
  `tests/helpers/term-host.mjs`), plus `cargo test`.
