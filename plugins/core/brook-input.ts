import { emitBoth } from "./both-names.ts";
/**
 * "phi:brook-input" {text} on pi.events: emitted by the remote plugin right before it calls pi.sendUserMessage for a
 * message brook typed in the phone composer (the hub's authenticated POST /prompt). Nothing else emits it: chat notes,
 * alerts, subagents and a plugin's hub queue() never do. Pi reports every sendUserMessage as input source "extension",
 * so this is how a plugin tells brook's phone message apart. A consumer matches it to the next input event with exactly
 * this text, uses it once, and drops it after BROOK_INPUT_TTL_MS.
 */
export const BROOK_INPUT = "phi:brook-input";
export interface BrookInput { text: string }
export const BROOK_INPUT_TTL_MS = 10_000;
/** Emit it for a hub prompt the phone composer sent (marked `brook: true`); anything else emits nothing. */
export const emitBrookInput = (events: { emit(name: string, data: unknown): void }, prompt: unknown, text: string): void => {
	if (typeof prompt === "object" && prompt !== null && (prompt as { brook?: unknown }).brook === true) emitBoth(events, BROOK_INPUT, { text } satisfies BrookInput);
};
