// @area relay/pins @speed commit
// @passes-on-base phi 2026-12-27 on macOS only: it cuts a terminal off when its shell ends. It fails there on Linux (CI), and the crate's own test fails on both.
// phi 2026-12-27: "who ends alpha's `cat`? If Phi writes a Ctrl+D into the pane, that could end brook's real Pi: fix it in the
// product with a test that fails without the fix." Closing a view typed Enter and Ctrl+D into its terminal (the pty library
// does so when its writer is dropped). A tmux client still attached at that moment passed both on to the session: a waiting
// draft would be sent, and Pi ends on Ctrl+D at an empty input.
// Rule: closing a terminal types nothing into it, however it ends: closed, its program gone, or the host stopped.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startHost } from "../../helpers/term-host.mjs";
import { testTmux } from "../../helpers/tmux-socket.mjs";

const call = (socketPath, path, method, body = {}) => new Promise((ok, bad) => {
	const r = request({ socketPath, path, method, headers: { "content-type": "application/json" } }, res => { let b = ""; res.on("data", c => { b += c; }); res.on("end", () => ok(b ? JSON.parse(b) : null)); });
	r.on("error", bad); r.end(method === "POST" ? JSON.stringify(body) : undefined);
});
const until = async (f, what) => { for (const end = Date.now() + 15_000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (await f()) return; assert.fail(`timed out: ${what}`); };

// The reader outlives its shell, as tmux's client does on Linux.
test("closing a terminal types nothing into it", async t => {
	const dir = mkdtempSync(join(tmpdir(), "phi-types-")), socket = join(dir, "t.sock"), up = join(dir, "up"), read = join(dir, "read"), ended = join(dir, "ended");
	const host = await startHost(socket, { env: { SHELL: "/bin/sh" } });
	t.after(() => host.stop());
	const tab = await call(socket, "/api/term/tabs", "POST", { cmd: `stty raw -echo; (trap '' HUP; touch ${up}; cat > ${read}; touch ${ended}) < /dev/tty & wait` });
	await until(() => existsSync(up), "the reader runs");
	await call(socket, `/api/term/tabs/${tab.id}/close`, "POST");
	await until(async () => !(await call(socket, "/api/term/tabs", "GET")).length, "the tab is gone");
	host.stop(); // it holds the terminal while the reader has it open; then the reader comes to its end
	await until(() => existsSync(ended), "the reader is done");
	assert.equal(JSON.stringify(readFileSync(read, "utf8")), '""');
});

const hasTmux = (() => { try { execFileSync("tmux", ["-V"], { stdio: "ignore" }); return true; } catch { return false; } })();
test("50 views of a session close, are detached or lose their host: its program reads only the draft typed before", { skip: !hasTmux && "no tmux" }, async t => {
	const { tmux, socket: server } = testTmux(t), dir = mkdtempSync(join(tmpdir(), "phi-types-")), read = join(dir, "read");
	tmux("new-session", "-d", "-s", "pi", `stty raw -echo; cat > ${read}`);
	await until(() => existsSync(read), "the program runs");
	tmux("send-keys", "-t", "=pi:", "-l", "draft");
	const clients = () => tmux("list-clients", "-F", "#{client_pid}").split("\n").filter(Boolean).length;
	for (const [n, how] of ["close", "close", "close", "detach", "stop"].entries()) {
		const socket = join(dir, `${n}.sock`), host = await startHost(socket, { env: { SHELL: "/bin/sh" } }), tabs = [];
		t.after(() => host.stop());
		for (let i = 0; i < 10; i++) tabs.push(await call(socket, "/api/term/tabs", "POST", { cmd: `tmux -S ${server} attach -t pi` }));
		await until(() => clients() === 10, "10 views are attached");
		if (how === "close") await Promise.all(tabs.map(x => call(socket, `/api/term/tabs/${x.id}/close`, "POST")));
		if (how === "detach") tmux("detach-client", "-s", "=pi");
		if (how === "stop") host.stop();
		else await until(async () => !(await call(socket, "/api/term/tabs", "GET")).length, "the tabs are gone");
		await until(() => clients() === 0, "no view is attached");
		host.stop();
		assert.equal(JSON.stringify(readFileSync(read, "utf8")), '"draft"', how);
	}
});
