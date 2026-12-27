// What the running turn does before it is in the session: the answer being written (its thinking and calls), and what Pi waits for.
// brook 2026-12-27: the page's one line says "Thinking…" only while thinking is the current step, and names the cause of a wait.
// `wait` is a field of its own in the snapshot: the Working row on the Mac and the page at density verbose do not read it.
//
// What an extension can see of a retry (Pi 1.12): the failed answer (message_end, stopReason "error"), agent_end, then nothing until
// the next agent_start or agent_settled. Pi's auto_retry_start (attempt, how long it waits) goes to its own screen only. So a run that
// ended in an error Pi retries, and has not settled a moment later, is waiting to try again; which try, and how long, is not said.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isRetryableAssistantError } from "@earendil-works/pi-ai";
import { quietly } from "../../core/stale.ts";
import { THINKING_SHORT, thinkingOf, type PiMessage } from "./remote-state.ts";

/** Pi works on and shows no step for it: why, and since when. */
interface TurnWait { text: string; since: number }

const CAUSES: [RegExp, string][] = [
  [/rate.?limit|too many requests|\b429\b/i, "Rate limit"],
  [/overloaded|at capacity|high demand|\b529\b/i, "The provider is overloaded"],
  [/\b40[13]\b|unauthori[sz]ed|authentication|sign.?in|log.?in/i, "Sign-in refused"],
  [/timed? ?out/i, "The provider timed out"],
  [/network|fetch failed|ECONN|socket|connection|terminated/i, "Connection lost"],
  [/\b5\d\d\b|server.?error|internal.?error|unavailable/i, "Provider error"],
];
/** The cause in a few words; the start of the error itself when it is none of the known ones. */
const causeOf = (error: string) => CAUSES.find(([re]) => re.test(error))?.[1] ?? (error.split("\n")[0].trim().slice(0, 80) || "The request failed");

/** `push(delay)`: something changed. `soonMs`: how long Pi may take to settle, or a provider to fail, before it counts as a wait. */
export function trackTurn(pi: ExtensionAPI, push: (delay?: number) => void, soonMs = 250) {
  let partial: PiMessage | undefined, wait: TurnWait | undefined, failed = "", began = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const took = new Map<number, number>(); // an answer's time -> how long it thought (ms)
  const set = (text?: string) => {
    clearTimeout(timer); timer = undefined;
    if (wait?.text === text) return;
    wait = text ? { text, since: Date.now() } : undefined; push();
  };
  const soon = (text: string) => { clearTimeout(timer); timer = setTimeout(quietly(() => set(text)), soonMs); timer.unref?.(); };

  pi.on("message_update", e => {
    const type = e.assistantMessageEvent.type, message = e.message as PiMessage;
    partial = message; if (wait || timer) set();
    if (type === "thinking_start") { began = Date.now(); push(); }
    // The page gets the start of a thought only: once that is sent, more of it changes nothing.
    else if (type === "thinking_delta") { if (thinkingOf(message.content).length <= THINKING_SHORT) push(400); }
    else if (type === "thinking_end") {
      const at = Number(message.timestamp);
      if (began) took.set(at, (took.get(at) ?? 0) + Date.now() - began);
      began = 0; if (took.size > 600) took.delete(took.keys().next().value!);
      push(150);
    }
    // brook 11-09: a call still streaming its arguments already shows its key detail (queries, url, command), like the Mac row.
    else if (type.startsWith("toolcall_")) push(150);
  });
  pi.on("message_end", e => {
    if (e.message.role !== "assistant") return;
    partial = undefined; set();
    failed = isRetryableAssistantError(e.message) ? causeOf(String(e.message.errorMessage ?? "")) : "";
  });
  pi.on("agent_end", () => { partial = undefined; if (failed) soon(`${failed}. Retrying…`); });
  pi.on("agent_start", () => { failed = ""; partial = undefined; set(); });
  pi.on("agent_settled", () => { failed = ""; partial = undefined; set(); });
  // A provider that tries again by itself says so only through its responses.
  pi.on("after_provider_response", e => { if (e.status >= 400) soon(`${causeOf(String(e.status))}. Waiting for the provider…`); else if (wait || timer) set(); });
  pi.on("session_before_compact", () => { failed = ""; set("Compacting the context…"); });
  pi.on("session_compact", () => set());
  pi.on("session_compact_failed", () => set());
  return {
    /** The answer being written, until its message_end. */
    partial: () => partial,
    /** Into the snapshot; nothing without a wait. */
    fields: () => (wait ? { wait } : {}),
    thoughtFor: (timestamp: number) => took.get(timestamp),
  };
}
