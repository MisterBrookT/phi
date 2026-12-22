// brook 11-09 (typing was slow in a 34K-entry session): getEntries() copies the whole session, getBranch() walks it and
// getContextUsage() projects the whole branch. Every keystroke repaints the footer and widgets, so render paths and
// timers read the session through here: reads refresh when the leaf (or model) moves. Remote Auto snapshots may also
// refresh context usage on a bounded cadence because physical limits can change under the same virtual model.
// tests/footer/flow-typing-perf.test.mjs fails any other call site that is not on its allow-list.
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

type Session = Pick<ExtensionContext, "sessionManager"> & Partial<Pick<ExtensionContext, "model" | "getContextUsage">>;
type Memo = { entries?: { leaf: unknown; value: any[] }; branch?: { leaf: unknown; value: any[] }; context?: { leaf: unknown; model: string; at: number; value: ReturnType<ExtensionContext["getContextUsage"]> } };

const memos = new WeakMap<object, Memo>();
const memoOf = (ctx: Session): Memo => {
	let m = memos.get(ctx.sessionManager);
	if (!m) memos.set(ctx.sessionManager, (m = {}));
	return m;
};

/** All session entries; the same array until the leaf moves. */
export function sessionEntries(ctx: Session): any[] {
	const m = memoOf(ctx), leaf = ctx.sessionManager.getLeafId();
	if (m.entries?.leaf !== leaf) m.entries = { leaf, value: ctx.sessionManager.getEntries() };
	return m.entries.value;
}

/** The current branch; the same array until the leaf moves. */
export function sessionBranch(ctx: Session): any[] {
	const m = memoOf(ctx), leaf = ctx.sessionManager.getLeafId();
	if (m.branch?.leaf !== leaf) m.branch = { leaf, value: ctx.sessionManager.getBranch() };
	return m.branch.value;
}

/** Context usage keyed by leaf and model; an optional max age bounds remote Auto refresh without changing footer reads. */
export function sessionContextUsage(ctx: Session, refresh?: { now: number; maxAge: number }): ReturnType<ExtensionContext["getContextUsage"]> {
	const m = memoOf(ctx), leaf = ctx.sessionManager.getLeafId();
	const model = `${ctx.model?.provider}/${ctx.model?.id}/${ctx.model?.contextWindow}`;
	if (!m.context || m.context.leaf !== leaf || m.context.model !== model || (refresh && refresh.now - m.context.at >= refresh.maxAge)) {
		m.context = { leaf, model, at: refresh?.now ?? Date.now(), value: ctx.getContextUsage?.() };
	}
	return m.context.value;
}
