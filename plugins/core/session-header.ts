import { closeSync, openSync, readSync } from "node:fs";

/** The first line of a session file: its id and folder. */
export function header(file: string): { id?: string; cwd?: string } {
	try {
		const fd = openSync(file, "r"), head = Buffer.alloc(8192);
		try { return JSON.parse(head.subarray(0, readSync(fd, head, 0, head.length, 0)).toString("utf8").split("\n")[0]) ?? {}; } finally { closeSync(fd); }
	} catch { return {}; } // empty, broken or gone
}
