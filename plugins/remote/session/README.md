# remote/session

What one Pi session publishes to the hub and receives back: the chat state the phone sees (remote-state), markdown rendering, live helpers, self-reload when Phi code changes, loopback proxy exemption. Used by remote/index.ts.

## Ownership

- **Writes:** ~/.phi/run/<pid>.json (run-file.ts), nothing on its own (index.ts posts to the hub).
- **Check:** `tests/remote/session/`.
