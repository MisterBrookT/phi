// One start per session, whoever starts it (2026-12-30: an outside alert and a page resume could open the same session
// twice, and other programs start sessions too). The claim is a file in Pi's own folder, ~/.pi/agent/run/start-<id>, made
// so that only one process can make it. Only its age counts, never a process id: a starter may exit right after the start.
// A failed start and the session's own end delete it. Another program that starts sessions follows the same rules, so change them together.
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { userAgent } from "./phi-home.ts";
import { header } from "./session-header.ts";

export const CLAIM_MS = 120_000;
/** A takeover is a few file calls; one this old was cut off by a crash. */
const TAKE_MS = 10_000;
const claimDir = () => join(userAgent(), "run");
const age = (file: string) => { try { return Date.now() - statSync(file).mtimeMs; } catch { return undefined; } };
function make(file: string): boolean {
	try { writeFileSync(file, JSON.stringify({ by: "phi", pid: process.pid, at: Date.now() }), { flag: "wx", mode: 0o600 }); return true; }
	catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") return false; throw e; }
}
/** An expired claim is replaced by one process only: the one that holds `.take`. */
function takeOver(file: string): boolean {
	const take = `${file}.take`;
	if ((age(take) ?? 0) > TAKE_MS) rmSync(take, { force: true });
	if (!make(take)) return false;
	try {
		if ((age(file) ?? Infinity) > CLAIM_MS) rmSync(file, { force: true });
		return make(file);
	} finally { rmSync(take, { force: true }); }
}

/** True = this process starts session `id` now; false = another one is doing it. */
export function claimStart(id: string, dir = claimDir()): boolean {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = join(dir, `start-${id}`);
	return make(file) || ((age(file) ?? Infinity) > CLAIM_MS && takeOver(file));
}
/** The start failed: it may be tried again at once. */
export function dropClaim(id: string, dir = claimDir()): void { rmSync(join(dir, `start-${id}`), { force: true }); }

/** The session `id` of this process ended. A claim made after this process began is another starter's, for the next one. */
export function sessionEnded(id: string, dir = claimDir()): void {
	if ((age(join(dir, `start-${id}`)) ?? 0) > process.uptime() * 1000) dropClaim(id, dir);
}

/** Runs `start` under the claim of the session in `file`. The id inside counts: a file keeps its name when its session gets a
 *  new id. `running` is asked again once the claim is ours: another start may have ended between the caller's look and now. */
export async function startOnce(file: string, start: () => Promise<void>, running?: (id: string) => Promise<boolean>): Promise<void> {
	const { id } = header(file);
	if (!id || !/^[\w.-]+$/.test(id)) return start();
	if (!claimStart(id)) throw new Error("this session is already starting");
	try {
		if (await running?.(id)) throw new Error("this session is already running");
		await start();
	} catch (e) { dropClaim(id); throw e; }
}
