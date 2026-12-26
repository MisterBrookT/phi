// The snapshot a session sends the hub, cut to fit one request. Kept apart from hub/remote-hub.ts so the
// extension that runs in every Pi (index.ts) does not load the hub server (tests/remote/flow-startup-imports.test.mjs).
import type { RemoteMessage } from "./remote-state.ts";
import type { RemoteSnapshot } from "./types.ts";

/** The rows as they are sent below chat detail 3: no thinking, and no row that held nothing else. */
const withoutThinking = (messages: RemoteMessage[]) => messages.flatMap((m): RemoteMessage[] => {
  if (m.role !== "assistant" || m.thinking === undefined) return [m];
  const { thinking: _t, ...rest } = m;
  return rest.text || rest.tools ? [rest] : [];
});

/** Drops the thinking (chat detail 3), then the oldest messages, until the JSON fits: each message is measured once, not the whole snapshot for every guess. */
export function fitRemoteSnapshot(snapshot: RemoteSnapshot, maxBytes = 1_300_000): RemoteSnapshot {
  const size = (x: unknown) => Buffer.byteLength(JSON.stringify(x) ?? "null");
  if (size(snapshot) <= maxBytes) return snapshot;
  if (snapshot.messages.some(m => "thinking" in m)) return fitRemoteSnapshot({ ...snapshot, messages: withoutThinking(snapshot.messages) }, maxBytes);
  const { messages } = snapshot;
  let left = maxBytes - size({ ...snapshot, messages: [] }), from = messages.length;
  // A message costs its own bytes, and a comma when another one follows it.
  while (from > 0 && (left -= size(messages[from - 1]) + (from < messages.length ? 1 : 0)) >= 0) from--;
  return { ...snapshot, messages: messages.slice(from) };
}
