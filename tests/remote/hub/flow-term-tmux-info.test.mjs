// @area relay/pins @speed commit
// brook 12-20 (via tools): opening a session row on /v2/ attaches its tmux (`tmux -L phi-hub attach -t name`), so the Pi runs in
// tmux's server, not under the tab, and Info showed no Pi section and no Outputs. Rule: a tab attached to a tmux session finds
// the Pi in that session's panes; /api/term/tabs/<id>/info then has its session (which the Pi section and Outputs read).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const hasTmux = (() => { try { execFileSync("tmux", ["-V"], { stdio: "ignore" }); return true; } catch { return false; } })();

test("a tab attached to a tmux session shows the Pi running in it", { skip: !hasTmux && "no tmux" }, async t => {
	const dir = mkdtempSync(join(tmpdir(), "phi-tmuxinfo-")), sock = `phi-test-${process.pid}`;
	process.env.STATE_EVENTS = join(dir, "events");
	const { emit } = await import("../../../state/index.ts");
	const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
	// A stand-in Pi: a process in a detached tmux session on a private server, registered with its pane's pid.
	execFileSync("tmux", ["-L", sock, "-f", "/dev/null", "new-session", "-d", "-s", "work pi", "sleep 600"]);
	t.after(() => { try { execFileSync("tmux", ["-L", sock, "kill-server"], { stdio: "ignore" }); } catch {} });
	const pid = Number(execFileSync("tmux", ["-L", sock, "list-panes", "-s", "-t", "work pi", "-F", "#{pane_pid}"], { encoding: "utf8" }).trim());
	emit("session", "S-tmux", "started", { fields: { pid, cwd: dir, name: "maker" } });
	const token = "x".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }), base = `http://127.0.0.1:${hub.port}`;
	t.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {}); await hub.close(); });
	// The same command openSession runs for a session in tmux.
	const tab = await (await fetch(`${base}/api/term/tabs`, { method: "POST", headers, body: JSON.stringify({ cmd: `tmux -L ${sock} attach -t "work pi"` }) })).json();
	let info = {};
	for (let i = 0; i < 40 && !info.session; i++) { await new Promise(r => setTimeout(r, 250)); info = await (await fetch(`${base}/api/term/tabs/${tab.id}/info`, { headers })).json(); }
	assert.equal(info.session?.id, "S-tmux", "Info finds the Pi in the attached tmux session");
	assert.equal(info.session?.name, "maker");
});
