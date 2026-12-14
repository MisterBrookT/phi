# remote/push

Web Push to the phone: VAPID keys, payload encryption, sending.

## How it is built

Files: `remote-push.ts`.

## Ownership

- **Writes:** push.json (VAPID keys + subscriptions) via the hub.
- **Check:** `node --test tests/remote/push/remote-push.test.mjs`.
