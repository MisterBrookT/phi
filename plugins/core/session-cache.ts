// brook 11-09 (typing was slow in a 34K-entry session): getEntries() copies the whole session, getBranch() walks it and
// getContextUsage() projects the whole branch. Every keystroke repaints the footer and widgets, so render paths and
// timers read the session only through here: each read runs again only when the session's leaf (or the model) moves.
// tests/footer/flow-typing-perf.test.mjs fails any other call site that is not on its allow-list.
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

type Session = Pick<ExtensionContext, "sessionManager"> & Partial<Pick<ExtensionContext, "model" | "getContextUsage">>;
type Memo = { entries?: { leaf: unknown; value: any[] }; branch?: { leaf: unknown; value: any[] }; context?: { leaf: unknown; model: string; value: ReturnType<ExtensionContext["getContextUsage"]> } };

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

/** Context usage; recomputed only when the leaf or the model (provider/id/window) changes. */
export function sessionContextUsage(ctx: Session): ReturnType<ExtensionContext["getContextUsage"]> {
	const m = memoOf(ctx), leaf = ctx.sessionManager.getLeafId();
	const model = `${ctx.model?.provider}/${ctx.model?.id}/${ctx.model?.contextWindow}`;
	if (m.context?.leaf !== leaf || m.context.model !== model) m.context = { leaf, model, value: ctx.getContextUsage?.() };
	return m.context.value;
}
