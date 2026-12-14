# Phi for Mac

One native window on the local hub page, the same page the phone uses. Built with [Tauri 2](https://tauri.app) (the Mac's own WebKit, ~6 MB).

The hub (`plugins/remote/hub`, 127.0.0.1:8787) serves everything. The app only opens it, signed in with this Mac's token (`~/.pi/agent/phi-remote/token`), so new features come from the hub, not from app updates.

```sh
cargo test                 # unit tests
cargo clippy -- -D warnings
./build.sh [--install]     # -> target/release/bundle/macos/Phi.app, signed (see docs/mac-app.md)
```

Plan and the Otty ideas we take: `docs/mac-app.md`.
