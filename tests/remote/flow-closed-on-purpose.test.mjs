// @area ui-phone @speed pr
// tools 2026-12-24 (.private/v2-terminal/STOPPED-SESSIONS.md, after 14 killed sessions left the sidebar): "Only a marked close
// on purpose removes a row. Anything else, or any doubt, keeps it as `stopped`." Rule here: a real pi in a real terminal sends
// DELETE /agent/<id>?closed=1 for /quit, Ctrl+D, Ctrl+C twice and an extension's shutdown() (page Close, Delete, `session end`),
// and a bare DELETE for SIGTERM, SIGHUP and a killed pane.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { closeWatch } from "../../plugins/remote/session/closed-on-purpose.ts";
import { startRemoteHub } from "../../plugins/remote/hub/remote-hub.ts";
import { testTmux } from "../helpers/tmux-socket.mjs";

const root = new URL("../..", import.meta.url).pathname, sleep = ms => new Promise(r => setTimeout(r, ms));
const skip = spawnSync("tmux", ["-V"]).status === 0 ? false : "needs tmux";

test("only a quit with the terminal put back and no signal counts as closed on purpose", () => {
	const make = isRaw => { const p = Object.assign(new EventEmitter(), { stdin: { isRaw } }), w = closeWatch(p); w.start("tui"); return { p, w }; };
	assert.equal(make(false).w.closed("quit"), true);
	assert.equal(make(true).w.closed("quit"), false, "killed: raw mode still on");
	assert.equal(make(undefined).w.closed("quit"), false, "no terminal: unknown");
	for (const r of ["reload", "new", "resume", "fork"]) assert.equal(make(false).w.closed(r), false, r);
	const { p, w } = make(false); p.emit("SIGHUP");
	assert.equal(w.closed("quit"), false, "killed while an external editor had the terminal");
	const rpc = closeWatch(p); rpc.start("rpc"); assert.equal(rpc.closed("quit"), false, "no terminal UI: not watched");
	w.stop(); assert.equal(p.listenerCount("SIGHUP") + p.listenerCount("SIGTERM"), 0);
});

test("today's hub drops the row with and without the mark", async t => {
	const token = "d".repeat(32), hub = await startRemoteHub({ token, port: 0, transports: [] });
	t.after(() => hub.close());
	const call = (path, method, body) => fetch(`http://127.0.0.1:${hub.port}${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body });
	for (const query of ["?closed=1", ""]) {
		await call("/agent/s1", "PUT", JSON.stringify({ name: "s", cwd: "/w", busy: false, messages: [], pid: process.pid }));
		assert.equal((await (await call("/api/sessions", "GET")).json()).length, 1);
		assert.equal((await call(`/agent/s1${query}`, "DELETE")).status, 200);
		assert.deepEqual(await (await call("/api/sessions", "GET")).json(), []);
	}
});

test("a real pi marks a close on purpose, and never a kill", { skip, timeout: 240_000 }, async t => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "c-"))), token = "e".repeat(32), tokenPath = join(dir, "token");
	const server = testTmux(t);
	t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
	writeFileSync(tokenPath, token, { mode: 0o600 });
	// A stand-in hub: it answers every call and keeps each session's id (by its folder) and its DELETE.
	const idOf = new Map(), deleted = new Map();
	const hub = createServer((q, r) => {
		let body = ""; q.on("data", d => { body += d; });
		q.on("end", () => {
			const url = new URL(q.url, "http://hub"), id = /^\/agent\/([^/]+)$/.exec(url.pathname)?.[1], next = url.pathname.endsWith("/next");
			if (id && q.method === "PUT") idOf.set(JSON.parse(body).cwd, id);
			if (id && q.method === "DELETE") deleted.set(id, url.search);
			setTimeout(() => { r.writeHead(200, { "content-type": "application/json" }); r.end(next ? '{"prompts":[]}' : "{}"); }, next ? 300 : 0);
		});
	});
	await new Promise(r => hub.listen(0, "127.0.0.1", r)); t.after(() => { hub.closeAllConnections(); hub.close(); });
	const ext = join(dir, "ext.ts");
	writeFileSync(ext, `import registerRemote from ${JSON.stringify(join(root, "plugins/remote/index.ts"))};
export default (pi: any) => { registerRemote(pi, { port: ${hub.address().port}, tokenPath: ${JSON.stringify(tokenPath)}, transports: [] });
	pi.registerCommand("extquit", { description: "x", handler: async (_a: string, ctx: any) => { ctx.shutdown(); } }); };`);
	const keys = (p, ...k) => server.tmux("send-keys", "-t", `=${p}:`, ...k), type = (p, s) => { keys(p, "-l", s); keys(p, "Enter"); };
	const ways = [
		["/quit", true, p => type(p, "/quit")], ["Ctrl+D", true, p => keys(p, "C-d")], ["Ctrl+C twice", true, p => keys(p, "C-c", "C-c")], ["extension shutdown", true, p => type(p, "/extquit")],
		["SIGTERM", false, (_p, pid) => process.kill(pid, "SIGTERM")], ["SIGHUP", false, (_p, pid) => process.kill(pid, "SIGHUP")], ["killed pane", false, p => server.tmux("kill-session", "-t", `=${p}`)],
	];
	server.tmux("new-session", "-d", "-s", "keep", "sleep 600");
	const cli = join(root, "node_modules/@earendil-works/pi-coding-agent/dist/cli.js");
	const until = async (f, p, label) => { for (let k = 0; k < 900; k++) { if (f()) return; await sleep(100); } let scr = ""; try { scr = server.tmux("capture-pane", "-p", "-t", `=${p}:`); } catch {} assert.fail(`${label}\n${scr}`); };
	// All at once: a pi takes 8 to 14 s to start on a busy Mac.
	await Promise.all(ways.map(async ([what, closed, end], i) => {
		const p = `p${i}`, cwd = join(dir, p); mkdirSync(cwd);
		server.tmux("new-session", "-d", "-s", p, "-x", "120", "-y", "40", "-c", cwd, "-e", "PHI_REMOTE_AUTOSTART=1", "-e", "PI_OFFLINE=1", `exec '${process.execPath}' '${cli}' --no-session --no-extensions -e '${ext}'`);
		await until(() => idOf.has(cwd), p, `${what}: never registered`);
		await sleep(1000);
		end(p, Number(server.tmux("display-message", "-p", "-t", `=${p}:`, "#{pane_pid}")));
		const id = idOf.get(cwd);
		await until(() => deleted.has(id), p, `${what}: no DELETE`);
		assert.equal(deleted.get(id), closed ? "?closed=1" : "", what);
	}));
});
