// One session per folder (brook 2026-12-30: "may cover his own new chats too"): `sessions.perFolder` in config.json says how many
// sessions a folder may have before a start there is refused. The check stands where every start passes, POST /api/launch: the
// page, the phone and `session start`. Resume, restart, wake and /side bring back or continue a session, and are not limited.
import { basename } from "node:path";
import { realpathSync } from "node:fs";

/** A start takes this long at most to join the list; until then it counts as a session of its folder. */
const JOIN_MS = 60_000;
interface Row { id: string; name: string; cwd: string; run?: string }
const real = (dir: string) => { try { return realpathSync(dir); } catch { return dir; } };

export function folderLimit(o: { limit: () => number; /** Live, asleep and waking sessions. */ rows: () => Row[] }) {
	const starting = new Map<string, Row & { at: number }>();
	return {
		/** Why `id` may not start in `dir` (a real path), with the session that is there. undefined = it may, and counts from now on. */
		take(id: string, dir: string, name = "a new session", now = Date.now()): { error: string; session: { id: string; name: string } } | undefined {
			const limit = o.limit(), rows = o.rows();
			for (const [k, s] of starting) if (now - s.at > JOIN_MS || rows.some(r => r.id === k)) starting.delete(k);
			// Asked again after a lost answer: it has its place already.
			if (starting.has(id) || rows.some(r => r.id === id)) return undefined;
			const there = [...rows.filter(r => !r.run && real(r.cwd) === dir), ...[...starting.values()].filter(s => s.cwd === dir)];
			if (limit && there.length >= limit) {
				const { id: sid, name: called } = there[0]!;
				return { error: `${basename(dir) || dir} already has ${there.length === 1 ? "a session" : `${there.length} sessions`}: ${there.map(r => r.name).join(", ")}.`, session: { id: sid, name: called } };
			}
			starting.set(id, { id, name, cwd: dir, at: now });
			return undefined;
		},
		/** It did not start. */
		free: (id: string) => { starting.delete(id); },
	};
}
