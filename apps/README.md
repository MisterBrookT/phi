# apps

Native apps that ship next to phi.

| App | What |
|---|---|
| `phi-mac/` | Mac app (Tauri): one native window on the hub page. See `docs/mac-app.md`. |
| `phi-term-host/` | Terminal host (Rust): one pty shell per terminal tab behind a unix socket; the hub (`plugins/remote/hub/term-proxy.ts`) is its one door. Built from source on first use and by each release, cached by source hash in `~/.phi/bin` (`term-bin.ts`). |

Kaji, the menu bar quota app that reads phi's accounts, lives in its own repo: github.com/MisterBrookT/kaji.
