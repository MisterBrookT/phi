// @area relay/pins @speed pr
// brook 2026-12-26: Phi owns the session list. Whatever the order of start, quit, crash, resume, Phi closing, hub restart and
// Mac restart: no session is lost, none has two Pis, and one he quit stays closed. PHI_SEED=<n> repeats a failed run.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { autoLaunches, recordLaunch, recordRegistered } from "../../../plugins/core/launch-guard.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { reopenAfterBoot } from "../../../plugins/remote/mac/reopen.ts";

const token = "c".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const random = seed => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };

async function run(t, seed, steps) {
	const rand = random(seed), slow = random(seed + 1), pick = list => list[Math.floor(rand() * list.length)], dir = mkdtempSync(join(tmpdir(), "phi-random-"));
	const sessionsDir = join(dir, "sessions"), runDir = join(dir, "run"), pis = [], want = new Map(), log = [];
	mkdirSync(join(sessionsDir, "w"), { recursive: true });
	const file = id => join(sessionsDir, "w", `2026-12-26_${id}.jsonl`), alive = id => pis.filter(p => p.up && (!id || p.id === id));
	let hub, base, boot = 1, n = 0;
	const call = (path, method = "GET", body) => fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
	const register = p => call(`/agent/${p.id}`, "PUT", { name: p.id, named: true, cwd: dir, busy: false, messages: [], pid: p.pid }).catch(() => {});
	const startPi = async id => {
		const child = spawn("sleep", ["600"], { stdio: "ignore" }), p = { id, pid: child.pid, child, up: true };
		pis.push(p); child.on("exit", () => { p.up = false; });
		await delay(rand() * 20); if (p.up) await register(p);
	};
	const stopPi = async (p, how) => {
		if (how !== "crash") await call(`/agent/${p.id}${how === "quit" ? "?quit=1" : ""}`, "DELETE").catch(() => {});
		p.child.kill("SIGKILL"); while (p.up) await delay(2);
	};
	const startHub = async () => {
		hub = await startRemoteHub({ token, port: 0, transports: [], plugins: [], phiHome: dir, sessionsDir, termSocket: join(dir, "t.sock"), timing: { staleMs: 5_000, sweepMs: 20 },
			launch: (_cwd, path) => { void startPi(basename(path, ".jsonl").split("_")[1]); return Promise.resolve(); }, onRegistered: (open, quit) => recordRegistered(open, runDir, boot, Date.now(), quit),
			stopped: { panes: async () => { await delay(5 + slow() * 25); return []; }, // as slow as tmux: a second tap lands inside the check
				 running: () => new Set(alive().map(p => p.id)), launchedAt: id => autoLaunches(runDir)[id] ?? 0, launching: (id, at) => recordLaunch(id, runDir, at), registerMs: 3_000 } });
		base = `http://127.0.0.1:${hub.port}`;
		for (const p of alive()) await register(p);
	};
	t.after(async () => { for (const p of alive()) p.child.kill("SIGKILL"); await hub?.close(); });
	const ids = state => [...want].filter(([, s]) => (state === "on" ? s === "on" : s !== "on")).map(([id]) => id);
	const ops = {
		start: async () => { const id = `S${++n}`; writeFileSync(file(id), JSON.stringify({ type: "session", version: 3, id, cwd: dir }) + "\n"); want.set(id, "on"); await startPi(id); },
		quit: async id => { want.set(id, "quit"); await stopPi(alive(id)[0], "quit"); },
		crash: async id => { want.set(id, "cut"); await stopPi(alive(id)[0], pick(["crash", "signal"])); },
		resume: async id => { want.set(id, "on"); const got = await Promise.all([1, 2].map(() => call("/api/resume", "POST", { id }).then(r => r.status))); assert.deepEqual(got.sort(), [202, 409]); },
		phi: async () => { const c = new AbortController(); await fetch(`${base}/api/events`, { headers, signal: c.signal }).catch(() => {}); c.abort(); },
		hub: async () => { await hub.close(); await startHub(); },
		mac: async () => {
			for (const p of alive()) await stopPi(p, pick(["crash", "signal"]));
			await hub.close(); await delay(5); boot = Date.now(); await delay(5); await startHub();
			await reopenAfterBoot({ dir: runDir, boot, bootId: String(boot), mode: () => "reopen", now: Date.now, sleep: () => delay(1), load: () => 0, live: async () => new Set(alive().map(p => p.id)),
				file: id => ({ file: file(id), cwd: dir }), start: async s => { await startPi(s.id); }, tab: async () => {}, log() {} });
			for (const [id, s] of want) if (s === "cut" && alive(id).length) want.set(id, "on"); // it ended moments before: either is right
		},
	};
	const state = async () => {
		const live = (await (await call("/api/sessions")).json()).map(s => s.id).sort(), pi = Object.fromEntries([...want.keys()].map(id => [id, alive(id).length]));
		return { live, pi, stopped: hub.stopped().map(s => s.id).sort() };
	};
	const good = s => { assert.deepEqual(s.pi, Object.fromEntries([...want].map(([id, w]) => [id, w === "on" ? 1 : 0])), "one Pi for each that runs"); assert.deepEqual(s.live, ids("on").sort(), "the live list"); assert.deepEqual(s.stopped, ids("off").sort(), "the stopped list"); };
	await startHub();
	for (let i = 0; i < steps; i++) {
		const on = ids("on"), off = ids("off"), op = pick(["start", ...(on.length ? ["quit", "crash"] : []), ...(off.length ? ["resume", "resume"] : []), "phi", "hub", "mac"]);
		const id = op === "resume" ? pick(off) : op === "quit" || op === "crash" ? pick(on) : undefined;
		log.push([op, id].filter(Boolean).join(" "));
		const why = e => `seed ${seed}, after ${log.join(", ")}: ${e.message}`;
		try { await ops[op](id); } catch (e) { assert.fail(why(e)); }
		for (const end = Date.now() + 4_000; ;) { try { good(await state()); break; } catch (e) { if (Date.now() > end || [...want.keys()].some(x => alive(x).length > 1)) assert.fail(why(e)); await delay(15); } }
	}
}
const seeds = process.env.PHI_SEED ? [Number(process.env.PHI_SEED)] : [1, 2, 117, 126, Date.now() % 1e6]; // 117, 126: a session that ended right after it came up could not be resumed for a minute
for (const seed of seeds) test(`any order of start, quit, crash, resume, hub and Mac restarts keeps every session, with one Pi (seed ${seed})`, t => run(t, seed, 25));
