#!/usr/bin/env node
// Release design step 1 (tools 2026-12-26): both Rust binaries of an unpacked release package run, not only exist.
//   node <unpacked package>/scripts/package-binaries.mjs [bin folder]   (called by scripts/release-package.mjs and release-compare.mjs)
// As in real use: bin/phi-hub starts the package's hub, the hub answers a request and starts bin/phi-term-host, and a terminal
// opened through it echoes. In a scratch home on a free port, with no relay; nothing of a live Phi is touched. Exit 0 = both ran.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { stopServer } from "./upgrade-check.mjs";

/** Where the package must run: brook's Mac. A newer deployment target or a library outside the system would not start there. */
export const MAC = { arch: "arm64", macos: "26.5" };
const newer = (a, b) => { const [x, y] = [a, b].map(v => v.split(".").map(Number)); return x[0] !== y[0] ? x[0] > y[0] : (x[1] ?? 0) > (y[1] ?? 0); };
/** Why a binary would not start on `mac`, or "". From `lipo -archs` and `otool -l` (its load commands). */
export function wrongBuild({ archs, load }, mac = MAC) {
	const min = /minos (\S+)/.exec(load)?.[1], foreign = [...load.matchAll(/^\s*name (\S+) \(offset/gm)].map(m => m[1]).filter(l => !/^\/(usr\/lib|System)\//.test(l));
	if (!archs.trim().split(/\s+/).includes(mac.arch)) return `built for ${archs.trim()}, not ${mac.arch}`;
	if (!min) return "names no macOS version";
	if (newer(min, mac.macos)) return `needs macOS ${min}, the Mac has ${mac.macos}`;
	return foreign.length ? `needs ${foreign.join(", ")}` : "";
}

const tool = (cmd, ...args) => execFileSync(cmd, args, { encoding: "utf8" });
const freePort = () => new Promise(ok => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
async function until(what, ms, get) {
	for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) { const v = await get(); if (v) return v; }
	throw Error(`timed out: ${what}`);
}

/** Types into the terminal and waits for what the shell worked out itself, so an echo of the typed line does not count. */
async function echoes(port, token, id) {
	const { WebSocket } = await import("ws");
	const ws = new WebSocket(`ws://127.0.0.1:${port}/api/term/ws/${id}?from=-1&token=${token}`); let out = "";
	ws.on("message", m => { out += m; });
	try {
		await new Promise((ok, bad) => { ws.once("open", ok); ws.once("error", bad); });
		ws.send(JSON.stringify({ t: "i", d: "echo pkg-$((40+2))\r" }));
		await until("the terminal's echo", 15_000, () => out.includes("pkg-42"));
	} finally { ws.terminate(); }
}

async function runBoth(root, bin, log) {
	const names = readdirSync(bin), of = crate => { const n = names.find(f => f.startsWith(`${crate}-`)); if (!n) throw Error(`${crate} is not in the package`); return join(bin, n); };
	for (const b of ["phi-hub", "phi-term-host"].map(of)) {
		const why = wrongBuild({ archs: tool("lipo", "-archs", b), load: tool("otool", "-l", b) });
		if (why) throw Error(`${b}: ${why}`);
	}
	log(`ok   both are built for ${MAC.arch}, macOS ${MAC.macos} or older, system libraries only`);
	// Short: the terminal host's socket path has a limit of 103 characters.
	const home = realpathSync(mkdtempSync("/tmp/phi-bins-")), agent = join(home, ".pi/agent"), token = "t".repeat(40), port = await freePort();
	const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const api = async (path, body) => { const r = await fetch(`http://127.0.0.1:${port}${path}`, { headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }); if (!r.ok) throw Error(`${path}: HTTP ${r.status}`); return r.json(); };
	mkdirSync(join(agent, "phi-remote"), { recursive: true }); writeFileSync(join(agent, "phi-remote/token"), token, { mode: 0o600 });
	writeFileSync(join(home, "options.json"), JSON.stringify({ transports: [], ottySync: false, reopen: false, cover: false, jobs: false, eventCap: false }));
	// CARGO: a binary the package lacks is not built here instead.
	const env = { PATH: process.env.PATH, HOME: home, SHELL: "/bin/bash", PI_CODING_AGENT_DIR: agent, PHI_HOME: join(home, ".phi"), PHI_PROACTIVE_DIR: join(home, "proactive"), PHI_MAC_CONTROLS: join(home, "mac.json"), PHI_SHARES_PATH: join(home, "shares.json"), PHI_TMUX_SOCKET: join(home, "s"), PHI_REMOTE_PORT: String(port), PHI_PACKAGES: "", PHI_BIN_DIR: bin, CARGO: "/usr/bin/false" };
	const { supervisorArgs } = await import("../plugins/remote/hub/hub-service.ts");
	const args = supervisorArgs({ root, code: "package-check", dir: home, live: root, execArgv: [] });
	args.splice(args.indexOf("--"), 0, "--options", join(home, "options.json"));
	const hub = spawn(of("phi-hub"), args, { env, stdio: "ignore" }), gone = new Promise(ok => { hub.once("exit", ok); hub.once("error", ok); });
	try {
		await until("the hub's first answer", 30_000, () => hub.exitCode === null && api("/api/sessions").catch(() => undefined));
		log("ok   phi-hub started the hub and it answered");
		const tab = await api("/api/term/tabs", { cwd: "/tmp" });
		await echoes(port, token, tab.id);
		log("ok   phi-term-host opened a terminal and it echoed");
	} catch (e) {
		try { log(readFileSync(join(home, "relay.log"), "utf8").slice(-1500)); } catch { /* the hub wrote no log */ }
		throw e;
	} finally {
		await api("/api/term/quit", {}).catch(() => {}); // the terminal host outlives its hub
		hub.kill("SIGTERM"); await gone;
		stopServer(join(home, "s")); // the hub's own tmux server outlives it too
		rmSync(home, { recursive: true, force: true, maxRetries: 5 });
	}
}

if (import.meta.main) {
	const log = m => console.log(`[package-binaries] ${m}`);
	try { const root = realpathSync(join(import.meta.dirname, "..")); await runBoth(root, process.argv[2] ? realpathSync(process.argv[2]) : join(root, "bin"), log); process.exit(0); }
	catch (e) { console.error(`[package-binaries] FAIL: ${e.message}`); process.exit(1); }
}
