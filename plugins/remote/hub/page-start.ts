// A new chat's start (POST /api/launch). The page picks the session's id before it asks, so it opens that session and no other,
// and asking again after a lost answer cannot start a second Pi. What already started is read from what outlives a hub handover:
// the session list, Phi's tmux server and the saved sessions.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { remoteSessionsDir } from "../mac/remote-mac.ts";
import { paneCommands } from "./stopped.ts";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** By the file's name alone: a new id is in none, and reading every file for that takes too long. */
async function saved(id: string, dir: string): Promise<boolean> {
	const folders = await readdir(dir).catch(() => []);
	const files = await Promise.all(folders.map(f => readdir(join(dir, f)).catch(() => [])));
	return files.some(list => list.some(f => f.endsWith(`_${id}.jsonl`)));
}

export function pageStarter(d: { live: (id: string) => boolean; panes?: () => Promise<string[]>; sessionsDir?: string }) {
	const going = new Map<string, Promise<{ status: number; error?: string }>>();
	const inTmux = async (id: string) => (await (d.panes ?? paneCommands)()).some(c => c.includes(id));
	const start = async (launch: (id?: string) => Promise<void>, id?: string) => {
		try {
			if (id && (d.live(id) || await inTmux(id) || await saved(id, d.sessionsDir ?? remoteSessionsDir))) return { status: 202 };
			await launch(id);
		} catch (error) {
			// The hub before a handover was starting the same id: tmux keeps one session of a name.
			if (id && await inTmux(id).catch(() => false)) return { status: 202 };
			return { status: 500, error: `Could not start Pi: ${error instanceof Error ? error.message : String(error)}` };
		}
		return { status: 202 };
	};
	/** Starts one Pi per id, however often and however close together it is asked. Without an id each call starts one. */
	return (id: unknown, launch: (id?: string) => Promise<void>) => {
		if (id === undefined) return start(launch);
		if (typeof id !== "string" || !UUID.test(id)) return Promise.resolve({ status: 400, error: "not a session id" });
		let run = going.get(id);
		if (!run) { run = start(launch, id).finally(() => going.delete(id)); going.set(id, run); }
		return run;
	};
}
