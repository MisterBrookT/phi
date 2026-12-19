// The snapshot a session sends the hub, cut to fit one request. Kept apart from hub/remote-hub.ts so the
// extension that runs in every Pi (index.ts) does not load the hub server (tests/remote/flow-startup-imports.test.mjs).
import type { RemoteSnapshot } from "../hub/remote-hub.ts";

export function fitRemoteSnapshot(snapshot: RemoteSnapshot, maxBytes = 1_300_000): RemoteSnapshot {
  if (Buffer.byteLength(JSON.stringify(snapshot)) <= maxBytes) return snapshot;
  let low = 0, high = snapshot.messages.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = { ...snapshot, messages: snapshot.messages.slice(middle) };
    if (Buffer.byteLength(JSON.stringify(candidate)) <= maxBytes) high = middle;
    else low = middle + 1;
  }
  return { ...snapshot, messages: snapshot.messages.slice(low) };
}
