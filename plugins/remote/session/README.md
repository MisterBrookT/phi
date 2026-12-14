# remote/session

What one Pi session publishes to the hub and receives back: the chat state the phone sees (remote-state), markdown rendering, live helpers, self-reload when Phi code changes, loopback proxy exemption. Used by remote/index.ts.

## How it is built

Files: `remote-autoreload.ts`, `remote-helpers.ts`, `remote-loopback.ts`, `remote-markdown.ts`, `remote-state.ts`, `tool-preview.ts`.

## Ownership

- **Writes:** nothing on its own (index.ts posts to the hub).
- **Check:** tests/remote-state*.test.mjs, tests/remote-markdown*.test.mjs, tests/remote-autoreload*.test.mjs.
