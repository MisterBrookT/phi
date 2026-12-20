// One screen-state model per session (brook 11-09: "ipad, mac, iphone side'd better share some same status, so that no one drift").
// Each plugin publishes its part here; screenState() is the ordered list every screen renders. The Mac TUI, the iPad
// and the iPhone draw these rows and decide nothing themselves (what shows, counts, order, folding); only width differs.
import { slotKinds } from "./widget-order.ts";
import { readConfig } from "./config.ts";
import type { SubagentRow } from "./subagent-line.ts";
import { liveLine, type LiveSession } from "./live-line.ts";

export interface TodoPart { done: number; total: number; now: string; items: TodoPartItem[] }
interface TodoPartItem { id: string; text: string; status: "pending" | "active" | "done"; parentId?: string; dependsOn?: string[]; agent?: string; after?: string }
/** The status row (idle only; while working, Pi's Working line carries the same words). kind picks its look. */
export interface StatusPart { text: string; kind: "wait" | "jobs" | "other"; spin: boolean; onWorking?: boolean }
/** Pi's Working row / the phone's Thinking row: the one live line (core/live-line.ts) and where each status item goes.
 * Every screen shows `text` as given (decided 11-10, one wording: "Thinking...", "Waiting on phi (x)"). */
export interface WorkingPart { text: string; place: Record<PlaceItem, Slot> }
/** The footer, computed by the footer plugin from events and cached here; render() and the phone only read it (brook 11-10).
 * Fixed slots (brook 11-11): line 1 path; line 2 metrics | notices
 * (talk, health, a plugin's notice) | right (model). */
export interface FooterPart { path: string; metrics?: string; notices?: string; right: string }
/** The base parts, plus any part a plugin registered a widget slot for (core/widget-order.ts registerWidgetSlot), by its kind. */
export interface ScreenParts { todo?: TodoPart; status?: StatusPart; subagents?: SubagentRow[]; footer?: FooterPart; statusText?: string; [plugin: string]: unknown }
export type ScreenRow =
	| { kind: "todo"; todo: TodoPart }
	| { kind: "status"; status: StatusPart }
	| { kind: "subagents"; subagents: SubagentRow[] }
	| { kind: "working"; working: WorkingPart }
	/** A plugin's own row: `{ kind, [kind]: part }`, shown while its part has a non-zero `count`. */
	| { kind: string; [part: string]: unknown };

/** Row kinds in the one fixed order (widget-order.ts): status, todo, plugin rows, subagents; then the input. */
export const screenOrder = (): string[] => slotKinds();

const parts = (): ScreenParts => ((globalThis as any).__phiScreen ??= {});
export function setScreenPart<K extends keyof ScreenParts & string>(key: K, value: ScreenParts[K] | undefined): void {
	const was = JSON.stringify(parts()[key] ?? null);
	if (value === undefined) delete parts()[key]; else parts()[key] = value;
	if (JSON.stringify(value ?? null) !== was) for (const fn of watchers().values()) { try { fn(key); } catch { /* one screen's error never blocks the others */ } }
}
/** brook 11-14 ("check every ... seems a bit like hard code"): a screen part that really changed (plan, a plugin strip, status,
 * workers, footer) tells its watchers at once; the phone pushes on it instead of polling. One watcher per name, so a
 * /reload replaces the old copy's watcher instead of adding one. */
const watchers = (): Map<string, (key: string) => void> => ((globalThis as any).__phiScreenWatch ??= new Map());
export function onScreenChange(name: string, fn: ((key: string) => void) | undefined): void {
	if (fn) watchers().set(name, fn); else watchers().delete(name);
}

/** Build the ordered rows from parts (pure, so tests feed it any state). Empty parts make no row. */
export function screenRows(p: ScreenParts): ScreenRow[] {
	const rows: ScreenRow[] = [];
	for (const kind of screenOrder()) {
		if (kind === "todo") { if (p.todo && p.todo.done < p.todo.total) rows.push({ kind, todo: p.todo }); }
		else if (kind === "status") { if (p.status?.text) rows.push({ kind, status: p.status }); }
		else if (kind === "subagents") { if (p.subagents?.length) rows.push({ kind, subagents: p.subagents }); }
		else if ((p[kind] as { count?: number } | undefined)?.count) rows.push({ kind, [kind]: p[kind] });
	}
	return rows;
}
export const screenState = (): ScreenRow[] => screenRows(parts());
/** The cached footer part, or undefined before the footer plugin has run. */
export const screenFooter = (): FooterPart | undefined => parts().footer;
/** The status row's text, also while working (for /btw); undefined when nothing temporary runs. */
export const screenStatusText = (): string | undefined => parts().statusText;
/** What the phone footer reads: the same slots as the Mac (brook 11-11), shipped as the payload's `footer`.
 */
export function phoneFooter(): { path?: string; metrics?: string; notices?: string; right?: string; status?: string } {
	const f = parts().footer, status = parts().statusText;
	// brook 12-20: path ("cwd (branch)") too, so the page's one-line footer shows the branch like the TUI.
	return { ...(f?.path ? { path: f.path } : {}), ...(f?.metrics ? { metrics: f.metrics } : {}), ...(f?.notices ? { notices: f.notices } : {}), ...(f?.right ? { right: f.right } : {}), ...(status ? { status } : {}) };
}

/** What the status row is about, from its text: a wait spins (quietly), jobs are still text. Jobs idle only.
 * Talk mode is not here: it lives in the bottom footer line (brook 11-09), FooterStatus.talk. */
export function statusPart(text: string | undefined, working = false): StatusPart | undefined {
	if (!text) return undefined;
	const kind = /^Waiting on /.test(text) ? "wait" : /background job|next check/.test(text) ? "jobs" : "other";
	// While working only a wait stays: the strip and the session lists read it here (no other source, 11-10).
	if (working && kind !== "wait") return undefined;
	return { text, kind, spin: kind === "wait" };
}

/** The working part for one live session: its live line, with the placement table. */
/* brook 12-03: the spinner keeps Pi's own style, only its working text ("Thinking..."); waits, helpers and checks live
 * in the one strip under the messages (phone wsStrip, Mac status row), never here. */
export function workingPart(s: LiveSession): WorkingPart {
	return { text: liveLine(s), place: PLACE() };
}

/** todo part from the todo plugin's items. `after` is a row's unfinished prerequisites, " (after 1, 2)" (brook 11-10),
 * built here once; the Mac widget (todo-list.ts) and the phone todo bar draw it as given (brook 11-17 step 5). */
export function todoPart(items: { id: string | number; text: string; status: string; parentId?: string | number; dependsOn?: (string | number)[]; agent?: string }[]): TodoPart | undefined {
	if (!items.length) return undefined;
	const done = items.filter(i => i.status === "done").length, now = items.find(i => i.status === "active") ?? items.find(i => i.status === "pending");
	const fin = new Set(items.filter(i => i.status === "done").map(i => String(i.id)));
	const after = (i: (typeof items)[number]) => { const u = i.status === "done" ? [] : (i.dependsOn ?? []).map(String).filter(d => !fin.has(d)); return u.length ? { after: ` (after ${u.join(", ")})` } : {}; };
	return { done, total: items.length, now: now?.text ?? "", items: items.slice(0, 60).map(i => ({ ...after(i), id: String(i.id), text: String(i.text).slice(0, 300), status: i.status as TodoPartItem["status"], ...(i.parentId === undefined ? {} : { parentId: String(i.parentId) }), ...(i.dependsOn?.length ? { dependsOn: i.dependsOn.map(String) } : {}), ...(i.agent ? { agent: i.agent } : {}) })) };
}

/** The screen with the working row last. A status row that says what the working row says (the wait, on the Thinking
 * row) is marked `onWorking` here, so no screen says it twice and none decides that itself (brook 11-17 step 5). */
export function withWorking<R extends { kind: string }>(screen: R[], working: WorkingPart): (R | ScreenRow)[] {
	const mark = (r: R) => r.kind === "status" && (r as any).status?.text === working.text ? { ...r, status: { ...(r as any).status, onWorking: true } } : r;
	return [...screen.filter(r => r.kind !== "working").map(mark), { kind: "working", working }];
}

/** The placement table (brook 11-09: "talk, waits, working late go in the footer; the spinner shows live work only").
 * Single source for every screen: each status item has exactly one slot, from knobs ui.aboveInput / ui.footer. */
export type PlaceItem = "talk" | "waits" | "health" | "jobs";
export type Slot = "aboveInput" | "footer";
/* brook 11-09 later: "Waiting on X" goes where "Thinking…" is (above the input), not the footer. */
const DEFAULT_PLACE: Record<PlaceItem, Slot> = { talk: "footer", waits: "aboveInput", health: "footer", jobs: "aboveInput" };
function placeOk(c: { aboveInput: string[]; footer: string[] }): boolean {
	const all = [...c.aboveInput, ...c.footer];
	return new Set(all).size === all.length && all.every(x => x in DEFAULT_PLACE);
}
export function PLACE(): Record<PlaceItem, Slot> {
	const c = readConfig().knobs.ui as { aboveInput: string[]; footer: string[] };
	if (!placeOk(c)) return { ...DEFAULT_PLACE };
	const out = { ...DEFAULT_PLACE };
	for (const x of c.aboveInput) out[x as PlaceItem] = "aboveInput";
	for (const x of c.footer) out[x as PlaceItem] = "footer";
	return out;
}
