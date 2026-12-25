// @area relay/pins @speed commit
// tools 2026-12-25: finbench-3 (Pi inside VS Code, remote never on) had no ~/.phi/run/<pid>.json, so release cleanup deleted
// the folder it ran from and its later starts failed. Rule: every Pi process has the file from its first session start, remote
// on or off; only a real quit deletes it; a subagent in the same process never touches its parent's.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import registerRemote from "../../../plugins/remote/index.ts";
import { runFile } from "../../../plugins/remote/session/run-file.ts";
import { piSession, say } from "../../helpers/pi-session.mjs";

const session = (id, mode = "tui") => ({ mode, sessionManager: { getSessionId: () => id } });
const loaded = root => ({ commit: "b916ad1", code: "abc123", loadedAt: 5, root });
function setup(t) {
	const dir = mkdtempSync(join(tmpdir(), "run-")), saved = process.env.PHI_RESTARTING;
	delete process.env.PHI_RESTARTING;
	t.after(() => { rmSync(dir, { recursive: true, force: true }); if (saved === undefined) delete process.env.PHI_RESTARTING; else process.env.PHI_RESTARTING = saved; });
	const file = join(dir, "42.json");
	return { open: root => runFile(loaded(root), dir, 42), there: () => existsSync(file), read: () => JSON.parse(readFileSync(file, "utf8")) };
}

test("written at session start; kept on reload, new, resume, fork and restart; deleted on quit", t => {
	const { open, there, read } = setup(t), one = open("/r/old"), tui = session("s1");
	one.start(tui);
	assert.deepEqual(read(), { pid: 42, sessionId: "s1", commit: "b916ad1", code: "abc123", loadedAt: 5, root: "/r/old" });
	for (const reason of ["reload", "new", "resume", "fork"]) { one.stop(tui, reason); assert.ok(there(), reason); one.start(tui); }
	process.env.PHI_RESTARTING = "1"; one.stop(tui, "quit"); delete process.env.PHI_RESTARTING;
	assert.ok(there(), "a restart is the same pid");
	const two = open("/r/new"); two.start(session("s2"));
	assert.deepEqual([read().root, read().sessionId], ["/r/new", "s2"], "names the release now loaded, so the old folder can go");
	two.stop(session("s2"), "quit");
	assert.equal(there(), false);
});

test("a subagent in its parent's process leaves the parent's file alone", t => {
	const { open, there, read } = setup(t), parent = open("/r/a"), child = open("/r/b");
	parent.start(session("parent")); child.start(session("child", "print"));
	assert.equal(read().sessionId, "parent");
	child.stop(session("child", "print"), "quit");
	assert.equal(read().sessionId, "parent");
	parent.stop(session("parent"), "quit");
	assert.equal(there(), false);
});

test("a process with only one-shot or subagent sessions has a file until the last one ends", t => {
	const { open, there, read } = setup(t), a = open("/r/a"), b = open("/r/a"), one = session("a", "print"), two = session("b", "print");
	a.start(one); assert.equal(read().oneShot, true, "marked: it never reloads"); b.start(two); a.stop(one, "quit");
	assert.ok(there(), "b still runs from it");
	b.stop(two, "quit");
	assert.equal(there(), false);
});

test("a real session that never turns remote on has the file, naming the code it runs; quit deletes it", async t => {
	const file = join(homedir(), ".phi", "run", `${process.pid}.json`);
	assert.equal(existsSync(file), false);
	const h = await piSession(t, () => say("ok"), { tools: [], extensions: [pi => registerRemote(pi, { port: 9, tokenPath: join(tmpdir(), "no-token"), transports: [] })] });
	const run = JSON.parse(readFileSync(file, "utf8"));
	assert.equal(run.sessionId, h.session.sessionManager.getSessionId());
	assert.equal(run.root, join(import.meta.dirname, "../../.."));
	await h.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
	assert.equal(existsSync(file), false);
});
