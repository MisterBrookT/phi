import { registerMessageRenderer } from "./shown-renderers.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Box, Spacer, Text } from "@earendil-works/pi-tui";
import { messageKindFor, messageKindOf } from "./message-kinds.ts";

/**
 * The one way Phi puts text into a session's context (brook 11-09 "transparency"): the model gets the full text,
 * and brook always sees the same message as Pi's box "[kind]" + summary that expands to the full text,
 * on the Mac (the renderer below) and on the phone (the same renderer, as a message block: core/shown-renderers.ts).
 */
/** `passive`: a state note, not new input (it was hidden before 11-09; goal idle counting still ignores it). */
export interface Injection { kind: string; summary: string; text: string; details?: Record<string, unknown>; passive?: boolean }
export interface InjectMark { kind: string; summary: string; passive?: boolean }
type SendOptions = { triggerTurn?: boolean; deliverAs?: "steer" | "followUp" | "nextTurn" };
type Send = (message: any, options?: SendOptions) => void;

const injectMark = (details: unknown): InjectMark | undefined => {
	const mark = (details as { inject?: InjectMark } | undefined)?.inject;
	return mark && typeof mark.kind === "string" && typeof mark.summary === "string" ? mark : undefined;
};

/** The Mac row (brook 11-17 "make them also the pi's official box ... same style context box"): Pi's own custom-message
 *  box, like [compaction]: bold "[kind]" label, then the summary with "(ctrl+o to expand)", full text when expanded. */
export const renderInjection = (message: { content?: unknown; details?: unknown }, { expanded, outputPad, keyText }: { expanded: boolean; outputPad?: number; keyText?: (k: string) => string }, theme: { fg: (c: any, s: string) => string; bg?: (c: any, s: string) => string }) => {
	const mark = injectMark(message.details) ?? { kind: "context", summary: "" };
	const text = typeof message.content === "string" ? message.content : "";
	const box = new Box(outputPad ?? 1, 1, (t: string) => theme.bg ? theme.bg("customMessageBg", t) : t);
	box.addChild(new Text(theme.fg("customMessageLabel", `\x1b[1m[${mark.kind}]\x1b[22m`), 0, 0));
	box.addChild(new Spacer(1));
	const key = keyText?.("app.tools.expand") ?? "ctrl+o";
	box.addChild(new Text(expanded ? theme.fg("customMessageText", `${mark.summary}\n\n${text}`)
		: theme.fg("customMessageText", `${mark.summary} (`) + theme.fg("dim", key) + theme.fg("customMessageText", " to expand)"), 0, 0));
	return box;
};

/** The message itself, for code that must hand Pi a message object (a context hook). */
export const injectionMessage = (customType: string, i: Injection) => ({
	customType, content: i.text, display: true as const, details: { ...i.details, inject: { kind: i.kind, summary: i.summary, ...(i.passive ? { passive: true } : {}) } },
});

/** /talk and its queue belong to an add-on. True = it holds this message and delivers it when /talk ends; no answer = send it now. */
function held(pi: ExtensionAPI, message: unknown, options?: SendOptions): boolean {
	const q: { message: unknown; options?: SendOptions; held?: unknown } = { message, options };
	pi.events.emit("pix:talk:hold", q);
	return q.held === true;
}

/** Register the visible renderer for `customType` and return its sender. `send` defaults to pi.sendMessage. */
export function injector(pi: ExtensionAPI, customType: string, send?: Send) {
	registerMessageRenderer(pi, customType, renderInjection);
	// brook 11-11: a new-message batch waits in the talk queue while talk mode is on (taps and reviews do not): the
	// message kind that owns this customType says which inputs wait (core/message-kinds.ts holdInTalk).
	const mayWait = (i: Injection) => !send && !!messageKindFor(customType)?.holdInTalk?.test(i.text);
	return (i: Injection, options?: SendOptions) => {
		const message = injectionMessage(customType, i);
		if (!(mayWait(i) && held(pi, message, options))) (send ?? (pi.sendMessage.bind(pi) as Send))(message, options);
	};
}

/** Sends an automatic input of a registered message kind (core/message-kinds.ts) as that kind's injection: its label,
 * its one-line summary (else the head line), the full text. One injector per kind, made on first use. */
export function kindInjector(pi: ExtensionAPI) {
	const made = new Map<string, ReturnType<typeof injector>>();
	return (text: string, options?: SendOptions) => {
		const k = messageKindOf(text);
		if (!k) return;
		const send = made.get(k.customType) ?? made.set(k.customType, injector(pi, k.customType)).get(k.customType)!;
		send({ kind: k.label, summary: k.summary(text) ?? text.split("\n")[0]!.replace(/^\[[^\]:]*:\s*|\]$/g, "").slice(0, 160), text }, options);
	};
}
