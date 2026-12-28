// A page part whose data belongs to another package: the hub runs that package's command, `node <package>/scripts/<name>.mjs`,
// and never imports it. The command prints one JSON object: exit 0 = done, 2 = refused with only {error}, 1 = crashed.
// A first read took 27 s on a busy Mac (2026-12-25) and the relay gives up after 15 s: after ANSWER_MS the answer is
// {pending: run} and the page asks for that run. A write cut off at LIMIT_MS may still have been done: {unsure: true}, and the
// page reads again before it says anything. Users: model-roles.ts, accounts.ts.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { HubRouteResult } from "../../core/hub-plugin.ts";
import { packageRoots } from "../../core/installed.ts";
import { quiet, quietly } from "../../core/stale.ts";

const ANSWER_MS = 8_000, LIMIT_MS = 60_000, KEEP_MS = 120_000;
/** `label` starts the error texts; `freshMs`: how long a finished read answers the next ones too. */
export interface CommandOptions {
	script: string; label: string; freshMs: number; answerMs?: number; limitMs?: number;
	/** Adds to an answer inside its run, with another call of the command. */
	finish?: (r: HubRouteResult, call: (args: string[]) => Promise<HubRouteResult>) => Promise<HubRouteResult>;
}

const parsed = (text: string): Record<string, unknown> | undefined => { try { const v = JSON.parse(text); return v && typeof v === "object" ? v : undefined; } catch { return undefined; } };

function runCommand(o: CommandOptions, file: string, args: string[], write: boolean): Promise<HubRouteResult> {
	const limitMs = o.limitMs ?? LIMIT_MS;
	return new Promise(done => {
		execFile(process.execPath, [file, ...args], { timeout: limitMs, killSignal: "SIGKILL", maxBuffer: 16 << 20 }, quietly((err, stdout) => {
			const body = parsed(stdout);
			if (!err && body) return done({ status: 200, body });
			if (err?.killed) return done(write ? { status: 200, body: { unsure: true } } : { status: 504, body: { error: `${o.label} took over ${Math.round(limitMs / 1000)} s; try again` } });
			if (err?.code === 2 && typeof body?.error === "string") return done({ status: 400, body: { error: body.error } });
			done({ status: 502, body: { error: `The ${o.label.toLowerCase()} command failed` } });
		}));
	});
}

export function packageCommand(o: CommandOptions) {
	const runs = new Map<string, Promise<HubRouteResult>>(), reads = new Map<string, string>();
	let lastWrite: Promise<unknown> = Promise.resolve();
	const run = async (file: string, args: string[], write: boolean) => { const r = await runCommand(o, file, args, write); return o.finish ? o.finish(r, more => runCommand(o, file, more, false)) : r; };
	const start = (work: Promise<HubRouteResult>) => {
		const id = randomUUID();
		runs.set(id, work);
		void quiet(() => work.then(() => { setTimeout(quietly(() => runs.delete(id)), KEEP_MS).unref(); }));
		return id;
	};
	/** The run's answer, or {pending} when it takes longer than one request may. */
	const answer = async (id: string): Promise<HubRouteResult> => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const later = new Promise<HubRouteResult>(r => { timer = setTimeout(quietly(() => r({ status: 200, body: { pending: id } })), o.answerMs ?? ANSWER_MS); });
		try { return await Promise.race([runs.get(id)!, later]); } finally { clearTimeout(timer); }
	};
	return {
		/** The installed command's file; none: the page part is not offered. */
		file: () => packageRoots().slice(1).map(r => join(r, "scripts", o.script)).find(f => existsSync(f)),
		/** The answer of a run that was still going. */
		later: (id: string): Promise<HubRouteResult> | HubRouteResult => runs.has(id) ? answer(id) : { status: 404, body: { error: `This answer is gone; open ${o.label} again` } },
		/** Reads with the same args share one run. */
		read(file: string, args: string[]) {
			const key = args.join("\0"), have = reads.get(key);
			if (have && runs.has(have)) return answer(have);
			const work = lastWrite.then(() => run(file, args, false)), id = start(work);
			reads.set(key, id);
			const forget = () => { if (reads.get(key) === id) reads.delete(key); };
			void quiet(() => work.then(r => { if (r.status === 200) setTimeout(quietly(forget), o.freshMs).unref(); else forget(); }));
			return answer(id);
		},
		/** Writes run one after another; a read after one is always a new run. */
		write(file: string, args: string[]) {
			const work = lastWrite.then(() => { reads.clear(); return run(file, args, true); });
			lastWrite = work.then(() => reads.clear());
			return answer(start(work));
		},
		/** A change phi makes itself, in its turn between the command's writes; the next read is a new run. */
		async change<T>(work: () => T): Promise<T> {
			const mine = lastWrite.then(work);
			lastWrite = mine.then(() => reads.clear(), () => {});
			return mine;
		},
		/** One call for the hub itself, which can wait for it. What it changes shows in the next read. */
		async once(file: string, args: string[], limitMs = LIMIT_MS): Promise<HubRouteResult> { try { return await runCommand({ ...o, limitMs }, file, args, false); } finally { reads.clear(); } },
	};
}
