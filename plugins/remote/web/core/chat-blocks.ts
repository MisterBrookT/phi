// What a chat holds, as one list of blocks in reading order (brook 12-27: "they are just two styles, one is verbose, one is concise.
// Same content, just different showing style."). A pure function of the session: it knows no style and builds no HTML. Every pane
// draws from it (the open chat, a split's other half, a helper's tab); core/chat-styles.ts says how each style shows a block.
// The page embeds the source of these functions, so it runs the very same code: plain JS in the bodies, no named inner functions.

export interface BlockStep { id: string; name: string; label?: string; call?: string; output?: string | null; isError?: boolean; images?: unknown[]; ms?: number; startedAt?: number; [k: string]: unknown }
export interface BlockMessage { id: string; role: string; text?: string; html?: string; images?: unknown[]; tools?: BlockStep[]; block?: unknown; background?: unknown; timestamp?: number }
export interface BlockSession { messages?: BlockMessage[]; busy?: boolean; question?: unknown; streaming?: string; streamingHtml?: string; card?: unknown }

/** The steps between two texts. `work` leaves out the questions; `now` is the step it is at (while `going`), else its last; `repaired` counts failures a later call made good. */
interface RunBlock { kind: "run"; key: string; group: string; steps: BlockStep[]; work: BlockStep[]; going: boolean; now?: BlockStep; since: number; ms: number; repaired: number }
export type Block = RunBlock
	| { kind: "message" | "card"; key: string; message: BlockMessage }
	/** `cont`: it goes on from an answer just above. `live`: it is being written. */
	| { kind: "text"; key: string; message: BlockMessage; cont: boolean; live?: boolean }
	/** Failures of the run `run` that nothing repaired: the last one, and how many more. */
	| { kind: "failure"; key: string; run: string; step: BlockStep; more: number }
	/** A run's questions, or (`ask`) the one Pi waits on now. */
	| { kind: "question"; key: string; steps: BlockStep[]; ask?: unknown }
	| { kind: "picture"; key: string; step: BlockStep }
	| { kind: "wait"; key: string; text: string; writing: boolean }
	| { kind: "pagecard"; key: string };

/** The failed steps that the same call made good later in the same turn. A label is cut at 120 characters (core/tool-summary.ts),
 * so past that Pi's whole call line decides. */
export function repairedSteps(messages: BlockMessage[]): Set<string> {
	const good = new Set<string>(), worked = new Set<string>();
	if (!messages.some(m => m.tools?.some(t => t.isError))) return good;
	for (let i = messages.length - 1; i >= 0; i--) {
		if (messages[i].role === "user") worked.clear();
		for (const t of (messages[i].tools || []).slice().reverse()) {
			if (!t.label || t.output == null) continue;
			const call = t.name + "\n" + (t.label.length < 120 ? t.label : t.call);
			if (!t.isError) worked.add(call); else if (worked.has(call)) good.add(t.id);
		}
	}
	return good;
}

/** A run's time in ms: from its first answer to what came after it, the next text, else its last call's end. Without the times, the calls' own. */
export function runTook(work: BlockStep[], messages: BlockMessage[], from: number, to: number): number {
	const start = messages[from].timestamp || 0, next = messages[to], last = messages[to - 1];
	if (!(start > 0)) return work.reduce((a, t) => a + (t.ms || 0), 0);
	const end = next?.role === "assistant" && next.timestamp ? next.timestamp : last.timestamp! + Math.max(0, ...(last.tools || []).map(t => t.ms || 0));
	return Math.max(0, end - start);
}

/** One run (messages `from` up to `to`) and what of it stands on its own: open failures, questions, pictures. */
export function runBlocks(steps: BlockStep[], messages: BlockMessage[], from: number, to: number, working: boolean, repaired: Set<string>): Block[] {
	const work = steps.filter(t => t.name !== "question"), asked = steps.filter(t => t.name === "question"), key = (work[0] || steps[0]).id, first = messages[from];
	const running = work.findLast(t => t.output == null), going = !!running || working;
	const bad = going ? [] : work.filter(t => t.output != null && t.isError), open = bad.filter(t => !repaired.has(t.id));
	const out: Block[] = [{ kind: "run", key, group: first.id, steps, work, going, now: running || work.at(-1),
		since: first.timestamp || running?.startedAt || 0, ms: going ? 0 : runTook(work, messages, from, to), repaired: bad.length - open.length }];
	if (open.length) out.push({ kind: "failure", key: "f" + key, run: key, step: open.at(-1)!, more: open.length - 1 });
	if (asked.length) out.push({ kind: "question", key: "q" + asked[0].id, steps: asked });
	for (const t of steps) if (t.images?.length) out.push({ kind: "picture", key: "p" + t.id, step: t });
	return out;
}

/** What someone other than Pi's answer put in the chat: a card (a notice, a job, another session's message), else a message. */
export function saidBlock(m: BlockMessage): Block {
	const card = m.block || m.background || m.role === "system" && /^<(div class="(only-you"|msgcard )|details class="loop-ctx quiet")/.test(m.html || "");
	return { kind: card ? "card" : "message", key: m.id, message: m };
}

/** What goes on now, always last. `wait` is what the Mac says it is at (its Working line), empty when idle. */
export function nowBlocks(s: BlockSession, wait: string, cont: boolean): Block[] {
	const out: Block[] = [];
	if (s.streaming) out.push({ kind: "text", key: "live", message: { id: "live", role: "assistant", text: s.streaming, html: s.streamingHtml }, cont, live: true });
	else if (s.question) out.push({ kind: "question", key: "ask", steps: [], ask: s.question });
	if (wait) out.push({ kind: "wait", key: "wait", text: wait, writing: !!s.streaming });
	else if (s.card && !out.length) out.push({ kind: "pagecard", key: "pagecard" });
	return out;
}

/** Pi works, and neither writes its answer nor waits for one. */
export function isWorking(s: BlockSession): boolean { return !!s.busy && !s.question && !s.streaming; }
export function saysText(m: BlockMessage): boolean { return !!(m.text || m.images?.length); }

/** The blocks of a session. */
export function chatBlocks(s: BlockSession, wait = ""): Block[] {
	const out: Block[] = [], messages = s.messages || [], repaired = repairedSteps(messages);
	let steps: BlockStep[] = [], from = 0, cont = false;
	for (const [i, m] of messages.entries()) {
		const answer = m.role === "assistant", says = !answer || saysText(m);
		if (says && steps.length) { out.push(...runBlocks(steps, messages, from, i, false, repaired)); steps = []; }
		if (says) out.push(answer ? { kind: "text", key: m.id, message: m, cont } : saidBlock(m));
		cont = answer;
		if (answer && m.tools?.length) { if (!steps.length) from = i; steps.push(...m.tools); }
	}
	if (steps.length) out.push(...runBlocks(steps, messages, from, messages.length, isWorking(s), repaired));
	return out.concat(nowBlocks(s, wait, cont));
}
