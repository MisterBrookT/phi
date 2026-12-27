// The snapshot a session sends the hub, cut to fit one request. Kept apart from hub/remote-hub.ts so the
// extension that runs in every Pi (index.ts) does not load the hub server (tests/remote/flow-startup-imports.test.mjs).
import type { RemoteSnapshot } from "./types.ts";

/** Drops the oldest messages until the JSON fits: each message is measured once, not the whole snapshot for every guess. */
export function fitRemoteSnapshot(snapshot: RemoteSnapshot, maxBytes = 1_300_000): RemoteSnapshot {
  const size = (x: unknown) => Buffer.byteLength(JSON.stringify(x) ?? "null");
  if (size(snapshot) <= maxBytes) return snapshot;
  const { messages } = snapshot;
  let left = maxBytes - size({ ...snapshot, messages: [], cut: true }), from = messages.length;
  // A message costs its own bytes, and a comma when another one follows it.
  while (from > 0 && (left -= size(messages[from - 1]) + (from < messages.length ? 1 : 0)) >= 0) from--;
  return { ...snapshot, messages: messages.slice(from), cut: true };
}
