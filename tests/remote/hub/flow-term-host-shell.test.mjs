// @area relay/pins @speed commit
// @passes-on-base phi 2026-12-27: asks the host's tab list, the info command went with /v2/ (#400); the rule is unchanged
// brook 2026-12-26 (Phi next, the terminal in the inspector: "this session's Pi, or a shell in its folder"). Rule: a session has
// one shell, in the hub's folder for it, the same for every page; a folder or session made up by the page gets none. With no
// page connected it closes after PHI_TERM_VIEW_MS, but never while something runs in it.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("one shell per session, in its folder; it closes unwatched, but not while something runs in it", async t => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "s-")));
	Object.assign(process.env, { STATE_EVENTS: join(dir, "events"), PHI_TERM_VIEW_MS: "1500", SHELL: existsSync("/bin/dash") ? "/bin/dash" : "/bin/sh" }); // dash (Linux's sh) reaps a finished job only at its next prompt
	const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
	const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), termSocket: join(dir, "t.sock") }), base = `http://127.0.0.1:${hub.port}`, pis = [];
	t.after(async () => { pis.forEach(p => p.kill()); await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {}); await hub.close(); });
	const post = body => fetch(`${base}/api/term/open-session`, { method: "POST", headers, body: JSON.stringify({ shell: true, ...body }) });
	assert.equal((await post({ id: "nobody", cwd: dir })).status, 404, "a folder from the page is ignored");
	// After the host is up: the first run may build it, and a session that stops reporting is dropped.
	for (const id of ["busy", "idle"]) {
		mkdirSync(join(dir, id)); pis.push(spawn("sleep", ["100"], { stdio: "ignore" })); // one process each: two sessions of one pid are one
		await fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: id, cwd: join(dir, id), busy: false, messages: [], pid: pis.at(-1).pid }) });
	}
	const opens = await Promise.all(["d1", "d2", "d3"].map(async device => (await post({ id: "busy", device, cwd: "/" })).json()));
	assert.equal(new Set(opens.map(o => o.id)).size, 1, "every page gets the same shell");
	assert.equal(opens[0].cwd, join(dir, "busy"));
	const idle = (await (await post({ id: "idle" })).json()).id;
	assert.notEqual(idle, opens[0].id);

	const connect = async id => {
		const ws = new WebSocket(`ws://127.0.0.1:${hub.port}/api/term/ws/${id}?token=${token}`), out = { ws, text: "" };
		ws.onmessage = e => { out.text += e.data; };
		await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
		return out;
	};
	const until = async (f, what) => { for (const end = Date.now() + 10000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (await f()) return; assert.fail(`timed out: ${what}`); };
	const there = async id => (await (await fetch(`${base}/api/term/tabs`, { headers })).json()).some(x => x.id === id);
	const a = await connect(opens[0].id), b = await connect(idle);
	a.ws.send(JSON.stringify({ t: "i", d: "pwd; sleep 6 & echo started-$((40+2))\r" }));
	await until(() => a.text.includes("started-42") && a.text.includes(join(dir, "busy")), "the shell runs in the folder");
	a.ws.close(); b.ws.close();
	await until(async () => !(await there(idle)), "the idle shell closed");
	await new Promise(r => setTimeout(r, 1000));
	assert.ok(await there(opens[0].id), "a shell with something running stays");
	assert.equal((await (await post({ id: "busy" })).json()).id, opens[0].id, "and is found again");
	await until(async () => !(await there(opens[0].id)), "it closes once that has ended");
});
