// What a chat holds, as one list of blocks in reading order (brook 12-27: "they are just two styles, one is verbose, one is concise.
// Same content, just different showing style."). A pure function of the session: it knows no style and builds no HTML. Every pane
// draws from it (the open chat, a split's other half, a helper's tab); core/chat-styles.ts says how each style shows a block.
// The page embeds the source of these functions, so it runs the very same code: plain JS in the bodies, no named inner functions.

export interface BlockStep { id: string; name: string; label?: string; call?: string; output?: string | null; isError?: boolean; images?: unknown[]; ms?: number; startedAt?: number; streaming?: boolean; thought?: string; full?: string; cut?: boolean; [k: string]: unknown }
export interface BlockThinking { id: string; text?: string; full?: string; live?: boolean; cut?: boolean; ms?: number }
export interface BlockMessage { id: string; role: string; text?: string; html?: string; images?: unknown[]; thinking?: BlockThinking; tools?: BlockStep[]; block?: unknown; background?: unknown; failed?: boolean; timestamp?: number }
/** Why Pi shows no step though it works, and since when. */
export interface BlockCause { text: string; since: number }
export interface BlockSession { id?: string; messages?: BlockMessage[]; busy?: boolean; question?: unknown; streaming?: string; streamingHtml?: string; wait?: BlockCause; dialog?: unknown; card?: unknown }

/** The steps between two texts or questions: Pi's thinking and its calls. `key`: the row it stands below, so it is the same block from the
 * turn's start, before its first step, to its end. `now` is the step it is at (while `going`), `cause` what it waits for.
 * `repaired` counts failures a later call made good. A step without output in a run that is not going was cut. */
interface RunBlock { kind: "run"; key: string; steps: BlockStep[]; going: boolean; now?: BlockStep; cause?: BlockCause; since: number; ms: number; repaired: number }
export type Block = RunBlock
	| { kind: "message" | "card"; key: string; message: BlockMessage }
	/** `cont`: it goes on from an answer just above. `alone`: no step before it. `live`: it is being written. */
	| { kind: "text"; key: string; message: BlockMessage; cont: boolean; alone: boolean; live?: boolean }
	/** Failures of the run `run` that nothing repaired: the last one, and how many more. */
	| { kind: "failure"; key: string; run: string; step: BlockStep; more: number }
	/** A question's step (`waits`: not answered yet), or (`ask`) the one Pi waits on now. */
	| { kind: "question"; key: string; step?: BlockStep; waits?: boolean; ask?: unknown }
	| { kind: "picture"; key: string; step: BlockStep }
	| { kind: "wait"; key: string; text: string; writing: boolean }
	| { kind: "pagecard"; key: string };
/** The list as it is made: the open run (its steps, from which message, below which row, in parts between questions). */
interface Making { out: Block[]; messages: BlockMessage[]; repaired: Set<string>; steps: BlockStep[]; from: number; at: string; asked: boolean; alone: boolean; cont: boolean }

/** The failed or cut steps that the same call made good later in the same turn. A label is cut at 120 characters
 * (core/tool-summary.ts), so past that Pi's whole call line decides. */
export function repairedSteps(messages: BlockMessage[]): Set<string> {
	const good = new Set<string>(), worked = new Set<string>();
	if (!messages.some(m => m.tools?.some(t => t.isError || t.output == null))) return good;
	for (let i = messages.length - 1; i >= 0; i--) {
		if (messages[i].role === "user") worked.clear();
		for (const t of (messages[i].tools || []).slice().reverse()) {
			if (!t.label) continue;
			const call = t.name + "\n" + (t.label.length < 120 ? t.label : t.call);
			if (t.output != null && !t.isError) worked.add(call); else if (worked.has(call)) good.add(t.id);
		}
	}
	return good;
}

/** A run's time in ms: from its first answer to its newest step's end, or to the answer that came after it. Without the times, or when
 * a question stood between its steps, the steps' own. */
export function runTook(m: Making, to: number): number {
	const start = m.messages[m.from]?.timestamp || 0, mine = new Set(m.steps);
	if (!(start > 0) || m.asked) return m.steps.reduce((a, t) => a + (t.ms || 0), 0);
	const ends = m.messages.slice(m.from, to + 1).filter(x => x.role === "assistant" && x.timestamp)
		.map(x => x.timestamp! + (x.thinking?.ms || 0) + Math.max(0, ...(x.tools || []).filter(t => mine.has(t)).map(t => t.ms || 0)));
	return Math.max(0, Math.max(start, ...ends) - start);
}

/** Ends the open run before message `to`: the run, then what of it stands on its own (open failures, pictures). `busy`: its session
 * works and this is its last run, so a step without output still runs. `working`: also between two steps. */
export function endRun(m: Making, to: number, busy: boolean, working: boolean, cause?: BlockCause): void {
	const steps = m.steps, key = "r" + m.at, running = busy ? steps.findLast(t => t.output == null) : undefined, going = !!running || working || !!cause;
	if (!steps.length && !going) return;
	const bad = going ? [] : steps.filter(t => t.thought === undefined && (t.output == null || t.isError)), open = bad.filter(t => !m.repaired.has(t.id));
	m.out.push({ kind: "run", key, steps, going, now: running || steps.at(-1), cause, since: m.messages[m.from]?.timestamp || running?.startedAt || cause?.since || 0,
		ms: going ? 0 : runTook(m, to), repaired: bad.length - open.length });
	if (open.length) m.out.push({ kind: "failure", key: "f" + m.at, run: key, step: open.at(-1)!, more: open.length - 1 });
	for (const t of steps) if (t.images?.length) m.out.push({ kind: "picture", key: "p" + t.id, step: t });
	m.steps = [];
}

/** Steps join the open run; a question stands between the steps before it and those after it. */
export function addSteps(m: Making, steps: BlockStep[], i: number, waits: boolean): void {
	for (const t of steps) {
		if (t.name === "question") {
			m.asked = true; endRun(m, i, false, false);
			m.out.push({ kind: "question", key: "q" + t.id, step: t, waits: waits && t.output == null });
			m.at = t.id; m.from = i;
		} else { if (!m.steps.length) m.from = i; m.steps.push(t); }
	}
	m.alone = false;
}

/** What someone other than Pi's answer put in the chat: a card (a notice, a job, another session's message), else a message. */
export function saidBlock(m: BlockMessage): Block {
	const card = m.block || m.background || m.role === "system" && /^<(div class="(only-you"|msgcard )|details class="loop-ctx quiet")/.test(m.html || "");
	return { kind: card ? "card" : "message", key: m.id, message: m };
}

/** An answer's thinking as a step. */
export function thoughtStep(t: BlockThinking): BlockStep {
	return { id: t.id, name: "thinking", thought: t.text || "", full: t.full, cut: t.cut || t.live, ms: t.ms, output: t.live ? null : "" };
}

/** One message of the session into the list. `held`: its calls are written after a text that is still being written, and wait for it. */
export function addMessage(m: Making, x: BlockMessage, i: number, busy: boolean, held: boolean): void {
	const answer = x.role === "assistant", text = !!(x.text || x.images?.length);
	if (answer && x.thinking) addSteps(m, [thoughtStep(x.thinking)], i, busy);
	if (!answer || text) {
		endRun(m, i, false, false);
		m.out.push(answer ? { kind: "text", key: x.id, message: x, cont: m.cont, alone: m.alone } : saidBlock(x));
		m.at = x.id; m.asked = false; m.alone = !answer;
	}
	if (!answer) m.cont = false; else if (!x.thinking || x.tools?.length || text) m.cont = true;
	if (x.tools?.length && !held) addSteps(m, x.tools, i, busy);
}

/** What Pi waits for (session/live-turn.ts); a dialog in the terminal waits for brook. */
export function waitCause(s: BlockSession): BlockCause | undefined {
	if (s.question) return undefined;
	if (s.wait?.text) return s.wait;
	const d = s.dialog;
	return typeof d === "string" && (s.busy || /sign.?in|log.?in/i.test(d)) ? { text: "Waiting for you in the terminal" + (d ? ": " + d : ""), since: 0 } : undefined;
}

/** Pi's last word is an answer it can stop at, so no step follows for sure. */
export function hasAnswered(m?: BlockMessage): boolean {
	return m?.role === "assistant" && !m.failed && !!(m.text || m.images?.length || m.thinking || m.tools);
}

/** What goes on now, always last. `line` is what the Mac's Working line says, empty when idle; a wait's cause says more. */
export function nowBlocks(m: Making, s: BlockSession, line: string, held: BlockStep[] | undefined): void {
	const text = waitCause(s)?.text || line, n = m.messages.length;
	if (s.streaming) {
		m.out.push({ kind: "text", key: "live", message: { id: "live", role: "assistant", text: s.streaming, html: s.streamingHtml }, cont: m.cont, alone: m.alone, live: true });
		if (held) { m.at = m.messages[n - 1].id; addSteps(m, held, n - 1, true); endRun(m, n, true, true); }
	} else if (s.question) m.out.push({ kind: "question", key: "ask", ask: s.question });
	if (text) m.out.push({ kind: "wait", key: "wait", text, writing: !!s.streaming });
	else if (s.card && !s.streaming && !s.question) m.out.push({ kind: "pagecard", key: "pagecard" });
}

/** The blocks of a session. */
export function chatBlocks(s: BlockSession, line = ""): Block[] {
	const messages = s.messages || [], n = messages.length, last = messages[n - 1], busy = !!s.busy, working = busy && !s.question && !s.streaming;
	const m: Making = { out: [], messages, repaired: repairedSteps(messages), steps: [], from: 0, at: messages[0]?.id || s.id || "", asked: false, alone: false, cont: false };
	const held = s.streaming && last?.tools?.[0]?.streaming ? last.tools : undefined;
	for (const [i, x] of messages.entries()) addMessage(m, x, i, busy, !!held && i === n - 1);
	if (!m.steps.length) m.from = n - 1;
	endRun(m, n, busy, working && (m.steps.length > 0 || m.asked || !hasAnswered(last)), waitCause(s));
	nowBlocks(m, s, line, held);
	return m.out;
}

/** The functions the page needs, for its source. */
export const chatBlocksSource = [repairedSteps, runTook, endRun, addSteps, saidBlock, thoughtStep, addMessage, waitCause, hasAnswered, nowBlocks, chatBlocks].map(String).join("\n");
