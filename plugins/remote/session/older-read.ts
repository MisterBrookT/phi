// The Pi's half of hub/older-ask.ts. The hub holds a session's newest 200 messages; what is older is drawn here, in the Pi that has the
// session, by the same code as the rest, a few turns at a time and only when somebody scrolls that far. Nothing of it is kept.
import type { MentionContext } from "../files/remote-files.ts";
import { markdownMedia } from "./remote-markdown.ts";
import { lightMessage, remoteMedia, remoteMessages, type PiMessage, type RemoteMessage } from "./remote-state.ts";

export interface OlderAsk { n: number; /** The messages just before this one. */ before?: string; /** One step, thought or block in full. */ whole?: string; /** One image. */ media?: string }
export interface OlderPage { messages: RemoteMessage[]; /** Older ones are left. */ more: boolean; /** `before` is not in this session (it went back to an earlier message). */ gone?: boolean }
export interface WholeText { id: string; input?: string; output?: string }
type Branch = readonly (PiMessage | undefined)[];

/** At least so many entries a time, then on to where a turn starts; a turn longer than `most` is cut, or its answer would hold up the Pi. */
const step = 40, most = 120, maxBytes = 900_000, previewChars = 240;
const said = (m: PiMessage | undefined) => m?.role === "user" || m?.role === "assistant";
/** A message id is "<time>-<place in the branch>", with "-skill" for the row above a skill's message. */
const placeOf = (id: string) => Number(/^\d+-(\d+)(?:-skill)?$/.exec(id)?.[1] ?? NaN);
/** Up to the next thing said: the results of a call come after it. */
const withResults = (branch: Branch, at: number) => { let end = at; while (end < branch.length && !said(branch[end])) end++; return end; };
function startBefore(branch: Branch, end: number): number {
	let start = Math.max(0, end - step);
	while (start > 0 && branch[start]?.role !== "user" && end - start < most) start--;
	while (start > 0 && !said(branch[start])) start--; // a result needs its call
	return start;
}
/** The newest of them that fit one answer, one at least. */
function fitting(messages: RemoteMessage[]): RemoteMessage[] {
	let from = messages.length, left = maxBytes;
	while (from > 0 && ((left -= Buffer.byteLength(JSON.stringify(messages[from - 1]))) >= 0 || from === messages.length)) from--;
	return messages.slice(from);
}

function before(branch: Branch, id: string, files: MentionContext, cwd: string): OlderPage {
	const end = placeOf(id), was = branch[end];
	if (!was || !id.startsWith(`${Number(was.timestamp) || 0}-`)) return { messages: [], more: false, gone: true };
	for (let to = end; to > 0;) {
		const start = startBefore(branch, to);
		const drawn = remoteMessages(branch.slice(0, withResults(branch, to)), files, start, cwd).filter(m => placeOf(m.id) < to).map(m => lightMessage(m, previewChars));
		const messages = fitting(drawn);
		if (messages.length) return { messages, more: start > 0 || messages.length < drawn.length };
		to = start; // nothing to show in these (hidden notes): further back
	}
	return { messages: [], more: false };
}

/** A step's full input and output, one whole thought, or a block message's full text, by its id. */
export function wholeText(messages: readonly RemoteMessage[], id: string): WholeText | undefined {
	for (const m of messages) {
		if (m.role === "system" && m.block && m.id === id) return { id, input: "", output: m.block.full };
		if (m.role !== "assistant") continue;
		if (m.thinking?.id === id) return { id, input: "", output: m.thinking.text };
		const tool = m.tools?.find(t => t.id === id);
		if (tool) return { id, input: tool.input, output: tool.output };
	}
	return undefined;
}
function whole(branch: Branch, id: string, files: MentionContext, cwd: string): WholeText | undefined {
	const time = /^thinking-(\d+)$/.exec(id)?.[1], place = placeOf(id);
	const has = (m: PiMessage | undefined) => m?.role === "assistant" && (time ? String(m.timestamp) === time : Array.isArray(m.content) && m.content.some((p: { type?: unknown; id?: unknown } | null) => p?.type === "toolCall" && p.id === id));
	const at = place >= 0 ? place : branch.findLastIndex(has);
	return branch[at] ? wholeText(remoteMessages(branch.slice(0, withResults(branch, at + 1)), files, at, cwd), id) : undefined;
}

interface Session { branch: () => Branch; files: () => MentionContext & { cwd: string }; addTimes: (messages: RemoteMessage[]) => void; tell: (n: number, answer: unknown) => Promise<unknown> }
/** Answers what the hub asks of this session. It remembers only where the images of the messages it drew are. */
export function olderReader({ branch: now, files: from, addTimes, tell }: Session): (ask: OlderAsk) => Promise<unknown> {
	const places = new Map<string, number>();
	const noteImages = (branch: Branch, messages: RemoteMessage[]) => {
		const first = messages[0], last = messages.at(-1);
		if (!first || !last) return;
		for (let i = placeOf(first.id), end = withResults(branch, placeOf(last.id) + 1); i < end; i++) for (const image of remoteMedia([branch[i]])) places.set(image.id, i);
		while (places.size > 500) places.delete(places.keys().next().value!);
	};
	const answer = (ask: OlderAsk) => {
		const branch = now(), files = from();
		if (ask.before) { const page = before(branch, ask.before, files, files.cwd); addTimes(page.messages); noteImages(branch, page.messages); return page; }
		if (ask.whole) return whole(branch, ask.whole, files, files.cwd);
		return remoteMedia([branch[places.get(ask.media ?? "") ?? -1]]).find(m => m.id === ask.media) ?? markdownMedia().find(m => m.id === ask.media);
	};
	return async ask => tell(ask.n, answer(ask));
}
