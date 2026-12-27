// @area relay/pins @speed commit
// brook (via 4u 14:25, 11-17): "VS Code in the browser (code-server) on the Mac, opened full-screen inside the same Phi page;
// a card with a file or PR jumps straight to it; with none, open where he left off." code-server listens on 127.0.0.1 only
// and the hub starts it on demand.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { codePath, codeServerHub, codeRelayAllowed } from "../../../plugins/remote/hub/code-server.ts";

const isDir = p => !/\.\w+$/.test(p);
test("a folder target opens that folder", () => {
	assert.equal(codePath({ path: "/Users/b/proj" }, "", isDir).path, "/?folder=%2FUsers%2Fb%2Fproj");
});
test("a file:line target opens its folder and jumps to the line", () => {
	const r = codePath({ path: "/Users/b/proj/src/a.ts", line: 42 }, "", isDir), q = new URL("http://x" + r.path).searchParams;
	assert.equal(q.get("folder"), "/Users/b/proj/src");
	assert.deepEqual(JSON.parse(q.get("payload")), [["openFile", "vscode-remote:///Users/b/proj/src/a.ts:42"], ["gotoLineMode", "true"]]);
});
test("no target opens where brook left off; relative paths are ignored", () => {
	assert.equal(codePath(undefined, "/Users/b/last", isDir).path, "/?folder=%2FUsers%2Fb%2Flast");
	assert.equal(codePath({ path: "../etc" }, "/Users/b/last", isDir).folder, "/Users/b/last");
});
test("the hub starts code-server on 127.0.0.1 once, on demand, and remembers the folder", async () => {
	const calls = [], opened = [], dir = mkdtempSync("/tmp/code-"); let running = false;
	const plugin = codeServerHub({ port: 4555, bin: "code-server", state: dir + "/code.json", settings: dir + "/User/settings.json", isDir, up: async () => running, spawn: (cmd, args) => { calls.push([cmd, ...args]); running = true; return {}; } })({ openPort: p => opened.push(p) });
	const r1 = await plugin.route("POST", "/api/code", async () => ({ path: "/w/p/a.ts", line: 3 }));
	assert.equal(r1.status, 200); assert.equal(r1.body.port, 4555);
	assert.equal(calls.length, 1); assert.ok(calls[0].join(" ").includes("--bind-addr 127.0.0.1:4555"));
	const r2 = await plugin.route("POST", "/api/code", async () => ({}));
	assert.equal(calls.length, 1, "already running: no second start");
	assert.equal(r2.body.path, "/?folder=%2Fw%2Fp", "no target: where he left off");
	assert.equal(plugin.route("GET", "/api/other", async () => ({})), undefined);
	assert.ok(codeRelayAllowed("/api/code", "POST"));
	// Rules (brook 12-27): asking for VS Code is what opens its port to pages; the page hears when the server is new;
	// with no page connected it ends itself (16 GB Mac); its own chat panel is off, but settings brook wrote stay his.
	assert.deepEqual([...new Set(opened)], [4555]);
	assert.equal(r1.body.started, true); assert.equal(r2.body.started, undefined);
	assert.match(calls[0].join(" "), /--idle-timeout-seconds 600/);
	assert.equal(JSON.parse(readFileSync(dir + "/User/settings.json", "utf8"))["chat.disableAIFeatures"], true);
	writeFileSync(dir + "/User/settings.json", "{\"mine\":1}"); running = false;
	await plugin.route("POST", "/api/code", async () => ({}));
	assert.equal(readFileSync(dir + "/User/settings.json", "utf8"), "{\"mine\":1}");
});
