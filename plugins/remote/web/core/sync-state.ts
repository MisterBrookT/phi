// Invariant #3 (brook 12-10): the phone's chat state is a pure function of what it had and the hub's answer to
// GET /api/sessions/<id>?after=<cursor> ({cursor, n, reset?, meta?, changed:[[index, message]…]}). The page
// (core/js/08-sessions.ts applySync) embeds this function's source, so the page runs the very same code.
// Plain JS in the body (no inner named bindings): the page embeds String(syncState).

export interface SyncAnswer { cursor: number; /** The oldest message the hub still holds. */ first?: number; n: number; reset?: boolean; /** Only for what came from the Pi itself (?ahead=): more is left; no Pi to ask; it does not know the message asked about. */ more?: boolean; away?: boolean; gone?: boolean; meta?: Record<string, unknown>; changed: [number, unknown][] }
export interface SyncedSession { id: string; messages: unknown[]; older: number; first?: number; cursor: number; [k: string]: unknown }

/** The next state: `have` (null on a reset or first open) patched with the answer. Messages before `older` were left out. */
export function syncState(id: string, have: SyncedSession | null | undefined, r: SyncAnswer): SyncedSession {
	const base = have ? have.older || 0 : r.changed[0]?.[0] ?? r.n, messages = have ? have.messages.slice() : [];
	for (const [i, m] of r.changed) if (i >= base) messages[i - base] = m;
	messages.length = Math.max(0, r.n - base);
	const { messages: _m, older: _o, cursor: _c, ...was } = have || ({} as Partial<SyncedSession>);
	return { ...(r.meta || was), id, messages, older: base, first: r.first || 0, cursor: r.cursor };
}

/** The turns before `have.older` (?before=), put in front. The cursor stays: what changed since comes with the next read. */
export function olderState(have: SyncedSession, r: SyncAnswer): SyncedSession {
	const at = r.changed[0]?.[0] ?? have.older, fits = at + r.changed.length === have.older;
	return { ...have, first: r.first || 0, ...(fits ? { messages: [...r.changed.map(x => x[1]), ...have.messages], older: at } : {}) };
}
