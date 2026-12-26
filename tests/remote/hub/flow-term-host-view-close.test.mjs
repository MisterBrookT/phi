// @area relay/pins @speed commit
// brook 2026-12-24 (v2-terminal): the terminal view opens one tab per device and session. Three test devices left 6 tmux
// clients attached after their pages closed, and a host with a tab open never swaps to a new release. Rule: a view's tab
// that no page has been connected to for PHI_TERM_VIEW_MS closes; one with a page connected stays; the Pi's tmux session lives on.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { testTmux } from "../../helpers/tmux-socket.mjs";

const hasTmux = (() => { try { execFileSync("tmux", ["-V"], { stdio: "ignore" }); return true; } catch { return false; } })();

test("a view's terminal closes once no page is connected; a watched one stays", { skip: !hasTmux && "no tmux" }, async t => {
	const dir = mkdtempSync(join(tmpdir(), "v-"));
	Object.assign(process.env, { STATE_EVENTS: join(dir, "events"), PHI_TERM_VIEW_MS: "1500" }); delete process.env.TMUX;
	const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
	const { tmux, stop } = testTmux(null, "phi-hub");
	const clients = name => tmux("list-clients", "-t", `=${name}`, "-F", "#{client_pid}").split("\n").filter(Boolean).length;
	const until = async (f, what) => { for (const end = Date.now() + 10000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (f()) return; assert.fail(`timed out: ${what}`); };
	const token = "v".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), termSocket: join(dir, "t.sock") }), base = `http://127.0.0.1:${hub.port}`;
	t.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {}); stop(); await hub.close(); });
	for (const name of ["seen", "left"]) {
		tmux("new-session", "-d", "-s", name, "sleep 600");
		await fetch(`${base}/agent/${name}`, { method: "PUT", headers, body: JSON.stringify({ name, cwd: dir, busy: false, messages: [], pid: Number(tmux("list-panes", "-t", `=${name}:`, "-F", "#{pane_pid}")) }) });
	}
	const post = body => fetch(`${base}/api/term/open-session`, { method: "POST", headers, body: JSON.stringify(body) });
	assert.equal((await post({ id: "nobody", device: "d1", pid: Number(tmux("list-panes", "-t", "=seen:", "-F", "#{pane_pid}")), cwd: dir })).status, 404, "a pid from the page is ignored");
	const two = await Promise.all([1, 2, 3].map(async () => (await (await post({ id: "seen", device: "d1" })).json()).id));
	assert.equal(new Set(two).size, 1, "opens at the same moment get one terminal");
	const open = async id => { const r = await post({ id, device: "d1" }), b = await r.json(); assert.equal(r.status, 200, JSON.stringify(b)); return b.id; };
	const connect = async id => { const ws = new WebSocket(`ws://127.0.0.1:${hub.port}/api/term/ws/${id}?token=${token}`); await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; }); return ws; };
	// 2026-12-26 (Phi next, the terminal in the inspector hides tmux's bar): the answer says which rows the bar takes, by the effective option.
	const bar = async () => (await (await post({ id: "seen", device: "d1" })).json()).bar;
	assert.deepEqual(await bar(), { rows: 1, top: false }, "tmux's default");
	tmux("set-option", "-g", "status", "off"); assert.deepEqual(await bar(), { rows: 0, top: false }, "inherited from the global option");
	tmux("set-option", "-t", "=seen:", "status", "3"); tmux("set-option", "-t", "=seen:", "status-position", "top"); assert.deepEqual(await bar(), { rows: 3, top: true }, "the session's own");
	const seen = await connect(await open("seen")), left = await connect(await open("left"));
	await until(() => clients("seen") === 1 && clients("left") === 1, "both attached");
	left.close();
	await until(() => clients("left") === 0, "the left terminal closed");
	assert.equal(clients("seen"), 1, "a watched terminal stays");
	tmux("has-session", "-t", "=left");
	seen.close();
});
