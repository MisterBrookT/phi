// @area relay/pins @speed pr
// brook 2026-12-28 (new session page, "The message is never lost if the start fails"): the page picks the id of the session it
// starts. Rule: one id starts one Pi and gets one answer, also when asked twice at once, again after a lost answer, or by the
// next hub after a handover; a wrong id starts nothing; a page that sends no id works as before.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { testTmux } from "../../helpers/tmux-socket.mjs";
import { startHubService } from "../../../plugins/remote/hub/hub-service.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const token = "p".repeat(40), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const ID = "0b7c2f0e-6d5a-4a53-9f0a-3f6f0c1f2a11";
const launchOn = port => async body => { const r = await fetch(`http://127.0.0.1:${port}/api/launch`, { method: "POST", headers, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };

test("one id starts one Pi: at once, after a lost answer and after a hub handover", { skip: spawnSync("tmux", ["-V"]).status !== 0 && "tmux is not installed" }, async t => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "ps-"))), bin = join(dir, "bin"), pis = join(dir, "pis"); mkdirSync(bin);
	const server = testTmux(t, "phi-hub"), cwd = join(realpathSync(homedir()), "work"); mkdirSync(cwd, { recursive: true });
	writeFileSync(join(bin, "pi"), `#!/usr/bin/env node\nrequire("node:fs").appendFileSync(${JSON.stringify(pis)}, process.argv.slice(2).join(" ") + "\\n"); setTimeout(() => {}, 600000);\n`); chmodSync(join(bin, "pi"), 0o755);
	const path = process.env.PATH; process.env.PATH = `${bin}${delimiter}${path}`; t.after(() => { process.env.PATH = path; });
	const tokenPath = join(dir, "token"); writeFileSync(tokenPath, token);
	const hub = () => startHubService({ transports: [], reopen: false, cover: false, watchCode: false, jobs: false, eventCap: false, mcpPort: false, port: 0, tokenPath, plugins: [], tmuxSocket: server.socket, net: { script: false, watchMs: false } });
	const one = await hub(), ask = launchOn(one.port), body = { path: cwd, prompt: "hello", model: "faux/m:high", id: ID };
	const both = await Promise.all([ask(body), ask(body)]);
	const again = await ask(body);
	await one.close();
	const two = await hub(); t.after(() => two.close());
	const later = await launchOn(two.port)(body);
	for (const r of [...both, again, later]) assert.deepEqual(r, { status: 202, body: { started: true, path: cwd, id: ID } });
	for (let i = 0; i < 200 && !existsSync(pis); i++) await new Promise(r => setTimeout(r, 50));
	assert.equal(server.tmux("list-sessions", "-F", "#{session_name}"), ID, "one session in tmux");
	assert.deepEqual(readFileSync(pis, "utf8").trim().split("\n"), [`--session-id ${ID} --model faux/m:high hello`]);
});

test("a wrong id starts nothing, a saved session's id starts nothing new, a failed start may be asked again, no id works as before", async t => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "ps-"))), sessions = join(home, "sessions"), launched = []; let broken = false;
	mkdirSync(join(sessions, "--x--"), { recursive: true });
	const hub = await startRemoteHub({ token, port: 0, home, sessionsDir: sessions, stopped: { panes: async () => [] }, launch: async (dir, session, first) => { if (broken) throw Error("no tmux"); launched.push(first); } });
	t.after(() => hub.close());
	const ask = launchOn(hub.port);
	for (const id of ["", "x", 5, "../../etc", ID + "'"]) assert.equal((await ask({ path: home, id })).status, 400, String(id));
	broken = true; const bad = await ask({ path: home, prompt: "a", id: ID });
	assert.deepEqual([bad.status, bad.body.error], [500, "Could not start Pi: no tmux"]);
	broken = false; assert.equal((await ask({ path: home, prompt: "a", id: ID })).status, 202);
	assert.deepEqual(launched, [{ prompt: "a", model: undefined, sessionId: ID }]);
	writeFileSync(join(sessions, "--x--", `2026_${ID}.jsonl`), "");
	assert.equal((await ask({ path: home, prompt: "a", id: ID })).status, 202);
	assert.equal(launched.length, 1, "the chat is there already");
	assert.equal((await ask({ path: home, prompt: "b" })).status, 202); assert.equal((await ask({ path: home, prompt: "b" })).status, 202);
	assert.equal(launched.length, 3);
});
