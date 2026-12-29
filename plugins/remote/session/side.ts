// /side (brook 2026-12-29: "see orca's /side, i want that"): a new session that knows this chat up to now, beside it. This Pi
// has the chat in memory, so it writes the small file; the hub starts a Pi on it (POST /api/resume). Nothing is written here.
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { type ExtensionAPI, type ExtensionContext, type SessionEntry, SessionManager } from "@earendil-works/pi-coding-agent";
import { markBrookMessage } from "../../core/ask-timeout.ts";
import { emitBrookInput } from "../../core/brook-input.ts";
import { injectionMessage, injector } from "../../core/inject.ts";
import { displayOnly } from "../../core/display-only.ts";
import { planFromResult } from "../../core/plan-state.ts";
import { sessionBranch } from "../../core/session-cache.ts";
import { SIDE_NAME, sideTitle } from "../api/side-chat.ts";
import { quietly } from "../../core/stale.ts";
import { takenIds } from "./taken-ids.ts";

const ENTRY = "phi-side";
/** In the spirit of Codex's side conversation (codex-rs/context-fragments/src/side_conversation.rs). */
const SIDE_NOTE = `This is a side chat, started beside the main chat. Everything above is the main chat's history, copied here for reference only.
The main agent goes on with that work in its own session. Do not continue, finish or repeat its tasks, plans, tool calls or approvals, and do not wait for its jobs or helpers.
Only what the user writes after this message is a request to you. Answer it directly, using the history where it helps.
You may read files and run commands that change nothing. Change files, git state or anything else only when the user asks for that here, after this message: the main agent works in the same folder.`;

type Message = { role?: string; stopReason?: string; toolCallId?: string; toolName?: string; details?: unknown; excludeFromContext?: boolean; content?: unknown };
const messageOf = (e: SessionEntry) => e.type === "message" ? e.message as Message : undefined;
const callsOf = (m: Message) => Array.isArray(m.content) ? (m.content as { type?: string; id?: string }[]).filter(p => p.type === "toolCall").map(p => String(p.id)) : [];

/** What the model still sees of a branch: from the last compaction on, whole messages only. No answer that was cut off, no tool
 *  call without its result. A plan loses its state, or the side chat would show and follow the main one's. */
export function sideHistory(branch: readonly SessionEntry[]): SessionEntry[] {
	const at = branch.findLastIndex(e => e.type === "compaction"), last = branch[at];
	const from = last?.type === "compaction" ? branch.findIndex(e => e.id === last.firstKeptEntryId) : -1;
	const kept = from >= 0 && from < at ? branch.slice(from, at).filter(e => e.type !== "compaction" && messageOf(e)?.role !== "system") : [];
	const seen = [...kept, ...branch.slice(Math.max(at, 0))];
	const answered = new Set(seen.flatMap(e => messageOf(e)?.role === "toolResult" ? [String(messageOf(e)!.toolCallId)] : [])), calls = new Set<string>(), ids = new Set<string>();
	const wholeMessage = (m: Message) => {
		if (m.role === "toolResult") return calls.has(String(m.toolCallId));
		if (m.role !== "assistant") return !m.excludeFromContext;
		const mine = callsOf(m);
		if (m.stopReason === "aborted" || m.stopReason === "error" || !mine.every(id => answered.has(id))) return false;
		for (const id of mine) calls.add(id);
		return true;
	};
	const stays = (e: SessionEntry) => {
		if (e.type === "message") return wholeMessage(e.message as Message);
		if (e.type === "custom_message") return !displayOnly(e.customType);
		return e.type === "context_edit" ? ids.has(e.targetId) : e.type === "compaction" || e.type === "branch_summary";
	};
	const out = seen.filter(e => stays(e) && ids.add(e.id));
	const firstKept = kept.find(e => ids.has(e.id))?.id ?? "";
	// Pi restores the tools from system messages only, not from the compaction's copy of them. This one stands before the
	// first kept entry, so the model does not get it twice.
	if (last?.type === "compaction" && last.systemMessage) out.unshift({ type: "message", id: randomUUID().slice(0, 8), parentId: null, timestamp: last.timestamp, message: last.systemMessage });
	return out.map((e, i) => {
		const parentId = out[i - 1]?.id ?? null, m = messageOf(e);
		if (e.type === "compaction") return { ...e, parentId, firstKeptEntryId: firstKept };
		if (e.type === "message" && m?.role === "toolResult" && planFromResult(String(m.toolName), m.details)) return { ...e, parentId, message: { ...e.message, details: undefined } } as SessionEntry;
		return { ...e, parentId };
	});
}
const hasChat = (entries: readonly SessionEntry[]) => entries.some(e => e.type === "compaction" || (e.type === "message" && messageOf(e)?.role !== "system"));

/** Write the side chat's own session file; the file of `ctx`'s session is not touched. */
async function writeSide(pi: ExtensionAPI, ctx: ExtensionContext, history: SessionEntry[], id: string, question: string): Promise<string> {
	const from = ctx.sessionManager, sm = SessionManager.create(ctx.cwd, from.getSessionDir() || undefined, { id, parentSession: from.getSessionFile() });
	const file = sm.getSessionFile(), lines: object[] = [sm.getHeader()!, ...history];
	if (!file) throw new Error("this session is not saved, so a side chat cannot be either");
	let parentId = history.at(-1)?.id ?? null;
	const add = (entry: object) => { const id = randomUUID().slice(0, 8); lines.push({ ...entry, id, parentId, timestamp: new Date().toISOString() }); parentId = id; };
	add({ type: "session_info", name: sideTitle(question) });
	if (ctx.model) add({ type: "model_change", provider: ctx.model.provider, modelId: ctx.model.id });
	add({ type: "thinking_level_change", thinkingLevel: pi.getThinkingLevel() });
	add({ type: "custom_message", ...injectionMessage(ENTRY, { kind: "side chat", summary: "knows the chat above; the main chat goes on with its work", text: SIDE_NOTE }) });
	add({ type: "custom", customType: ENTRY, data: { question } });
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, lines.map(l => JSON.stringify(l) + "\n").join(""), { flag: "wx" });
	return file;
}

const UUID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\s+|$)/;
/** `hub`: a request to the hub with this Mac's token. */
export function registerSide(pi: ExtensionAPI, hub: (path: string, init: RequestInit) => Promise<Response>): void {
	/** The page picks the new session's id, to show it before it is up; a terminal gives none. */
	const side = async (args: string, ctx: ExtensionContext) => {
		const page = UUID.exec(args)?.[1], question = args.replace(UUID, "").trim();
		const refuse = (why: string) => { ctx.ui.notify(why, "warning"); if (!page && question) ctx.ui.setEditorText(`/side ${question}`); };
		const history = sideHistory(sessionBranch(ctx) as SessionEntry[]);
		if (!hasChat(history)) return refuse("This chat is still empty, so there is nothing to ask beside it. Ask here.");
		try {
			const file = await writeSide(pi, ctx, history, page ?? randomUUID(), question);
			const res = await hub("/api/resume", { method: "POST", body: JSON.stringify({ path: file, parent: ctx.sessionManager.getSessionId() }) });
			if (!res.ok) { await unlink(file); throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `the hub answered ${res.status}`); }
			ctx.ui.notify(`Side chat started: ${sideTitle(question)}`, "info");
		} catch (e) { refuse(`The side chat did not start: ${e instanceof Error ? e.message : String(e)}`); }
	};
	injector(pi, ENTRY); // draws the note as Pi's own box
	for (const name of ["side", "btw"]) pi.registerCommand(name, { description: "Ask beside this chat, in a new chat that knows it; the work here goes on", handler: side });

	// In the side chat itself: its question is its first message, once, also when its Pi was stopped before it could ask.
	const question = (ctx: ExtensionContext): string | undefined => {
		const branch = sessionBranch(ctx) as SessionEntry[], at = branch.findLastIndex(e => e.type === "custom" && e.customType === ENTRY), e = branch[at];
		if (e?.type !== "custom" || branch.slice(at).some(x => messageOf(x)?.role === "user")) return undefined;
		return String((e.data as { question?: unknown } | undefined)?.question ?? "");
	};
	const taken = (ctx: ExtensionContext) => takenIds(ctx, (type, data) => pi.appendEntry(type, data));
	pi.on("session_start", (_event, ctx) => {
		const text = question(ctx), id = ctx.sessionManager.getSessionId();
		if (!text || !taken(ctx).take(id)) return;
		taken(ctx).wait(id, text); // the page shows its own copy, under the session's id, until this one is in the chat
		setTimeout(quietly(() => { markBrookMessage(); emitBrookInput(pi.events, { brook: true }, text); pi.sendUserMessage(text); }), 0);
	});
	pi.on("message_end", (event, ctx) => {
		const m = event.message;
		if (m.role !== "user" || question(ctx) === undefined) return;
		const text = typeof m.content === "string" ? m.content : m.content.map(p => p.type === "text" ? p.text : "").join("\n");
		taken(ctx).wrote(text, m.timestamp);
		if (pi.getSessionName() === SIDE_NAME) pi.setSessionName(sideTitle(text));
	});
}
