# apps

Native apps that ship next to phi.

| App | What |
|---|---|
| `phi-mac/` | Mac app (Tauri): one native window on the hub page. See `docs/mac-app.md`. |
| `phi-term-host/` | Terminal host (Rust): one pty shell per terminal tab behind a unix socket; the hub (`plugins/remote/hub/term-proxy.ts`) is its one door. Built from source on first use and by each release, cached by source hash in `~/.phi/bin` (`rust-bin.ts`). |
| `phi-hub/` | Hub supervisor (Rust): process-compose starts `hub-service.ts`, which execs it; it runs the hub in a Node worker and hands over to a new worker on a release flip with a gap under 2 s for the phone. Same build and cache as the terminal host. |
| `gateway/` | The Mac's model gateway (`127.0.0.1:8318`): what mackit starts (svkit until it has moved), its usage records and the in-use check. Python and sh, not built. |

Kaji, the menu bar quota app that reads phi's accounts, lives in its own repo: github.com/MisterBrookT/kaji.
