// Who leads which session, as set on the board: the add-on's when it has the functions, else phi.db (core/addon-api.ts).
import { addonApi, testHome } from "../../core/addon-api.ts";
import { kvGet, kvSet } from "../../core/phidb.ts";

/** `parents`: session id -> its lead's id, "" = set to none. `times`: when each was set. */
export interface SessionParents { parents: Record<string, string>; times: Record<string, number> }
interface Api { sessionParents(home?: string): SessionParents; updateSessionParents(fn: (now: SessionParents) => SessionParents | undefined, home?: string): SessionParents }
const api = () => addonApi<Api>("session", ["sessionParents", "updateSessionParents"]);

export function sessionParents(home?: string): SessionParents {
	const theirs = api();
	if (theirs) return theirs.sessionParents(testHome(home));
	return { parents: kvGet<Record<string, string> | null>("session-parents", {}, home) ?? {}, times: kvGet<Record<string, number> | null>("session-parent-times", {}, home) ?? {} };
}
/** `fn` only computes, from what is stored now: the new pair, or undefined for no change. */
export function updateSessionParents(fn: (now: SessionParents) => SessionParents | undefined, home?: string): void {
	const theirs = api();
	if (theirs) { theirs.updateSessionParents(fn, testHome(home)); return; }
	const next = fn(sessionParents(home));
	if (next) { kvSet("session-parents", next.parents, home); kvSet("session-parent-times", next.times, home); }
}
