// What every bench part needs: a scratch home nobody else uses, a real hub worker in it, and questions to the probe.
import { fork, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { HUB_NODE_FLAGS } from "../../plugins/remote/hub/hub-service.ts";

export const root = fileURLToPath(new URL("../..", import.meta.url));
export const probe = join(root, "scripts/bench/probe.mjs");
export const TOKEN = "b".repeat(32);
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function until(what, check, ms = 60_000) {
	for (const end = Date.now() + ms; ;) { const v = await check(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(20); }
}

/** A home of its own: the parts never see ~/.pi, ~/.phi, a login or the live hub and tmux server. `stop` undoes everything added with `after`. */
export function scratch() {
	const home = mkdtempSync(join(tmpdir(), "phb-")), agent = join(home, ".pi/agent"), undo = [];
	mkdirSync(join(agent, "phi-remote"), { recursive: true }); mkdirSync(join(home, ".phi"));
	writeFileSync(join(agent, "phi-remote/token"), TOKEN, { mode: 0o600 });
	const env = { PATH: process.env.PATH, TMPDIR: tmpdir(), LANG: "en_US.UTF-8", TERM: "xterm-256color", HOME: home, PHI_HOME: join(home, ".phi"), PI_CODING_AGENT_DIR: agent, PHI_PACKAGES: "",
		PHI_HERMETIC: "1", PHI_TMUX_SOCKET: join(home, "tmux"), PI_OFFLINE: "1", PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright") };
	return { home, agent, env, after: f => undo.push(f), stop: async () => { for (const f of undo.reverse()) await f(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }); } };
}

/** `n` processes that only sleep: the hub drops a session whose pid is gone and takes two sessions of one pid for a reload. */
export function pids(s, n) {
	const all = Array.from({ length: n }, () => spawn("sleep", ["3600"], { stdio: "ignore" }));
	s.after(() => { for (const p of all) p.kill(); });
	return all.map(p => p.pid);
}

/** The probe's counters of one process; `gc` collects first and adds the memory numbers. */
export const ask = (sock, what = "gc") => new Promise((ok, bad) => {
	let text = "";
	connect(sock, function () { this.write(what); }).on("data", d => { text += d; }).on("end", () => { try { ok(JSON.parse(text)); } catch (e) { bad(e); } }).on("error", bad);
});

const freePort = () => new Promise((ok, bad) => { const s = createServer().once("error", bad).listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** The hub worker as the supervisor starts it (same file, flags and messages), without what reaches outside: Otty, the relay, the cover. */
export async function startHub(s, { nodeArgs = [] } = {}) {
	const port = await freePort(), sock = join(s.home, "hub.sock");
	const child = fork(join(root, "plugins/remote/hub/hub-service.ts"), ["--worker"], { cwd: s.home, execArgv: [...HUB_NODE_FLAGS, "--import", probe, ...nodeArgs], env: { ...s.env, PHI_BENCH_SOCK: sock }, stdio: ["ignore", "ignore", "inherit", "ipc"] });
	const gone = new Promise(r => child.once("exit", r));
	s.after(async () => { if (child.exitCode === null && child.connected) child.send({ type: "stop" }); const t = setTimeout(() => child.kill("SIGKILL"), 5000); await gone; clearTimeout(t); });
	await new Promise((ok, bad) => {
		child.on("message", m => { if (m?.type === "up") ok(); });
		void gone.then(code => bad(new Error(`the hub worker ended (${code})`)));
		child.send({ type: "start", options: { port, tmuxSocket: "", transports: [], ottySync: false, reopen: false, cover: false, mcpPort: false, net: { script: false, watchMs: false } } });
	});
	const base = `http://127.0.0.1:${port}`, headers = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
	const call = async (method, path, body, signal) => { const r = await fetch(base + path, { method, headers, signal, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) }); const text = await r.text(); if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 200)}`); return text ? JSON.parse(text) : undefined; };
	return { port, base, pid: child.pid, sock, call };
}
