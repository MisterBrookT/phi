// @area relay/pins @speed commit
// brook (via 4u 14:25, 11-17): "VS Code in the browser (code-server) on the Mac, opened full-screen inside the same Phi page;
// a card with a file or PR jumps straight to it; with none, open where he left off." code-server listens on 127.0.0.1 only
// and the hub starts it on demand.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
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
	const calls = []; let running = false;
	const plugin = codeServerHub({ port: 4555, bin: "code-server", state: mkdtempSync("/tmp/code-") + "/code.json", isDir, up: async () => running, spawn: (cmd, args) => { calls.push([cmd, ...args]); running = true; return {}; } })({});
	const r1 = await plugin.route("POST", "/api/code", async () => ({ path: "/w/p/a.ts", line: 3 }));
	assert.equal(r1.status, 200); assert.equal(r1.body.port, 4555);
	assert.equal(calls.length, 1); assert.ok(calls[0].join(" ").includes("--bind-addr 127.0.0.1:4555"));
	const r2 = await plugin.route("POST", "/api/code", async () => ({}));
	assert.equal(calls.length, 1, "already running: no second start");
	assert.equal(r2.body.path, "/?folder=%2Fw%2Fp", "no target: where he left off");
	assert.equal(plugin.route("GET", "/api/other", async () => ({})), undefined);
	assert.ok(codeRelayAllowed("/api/code", "POST"));
	// brook 11-17 "i need it in ipad" (chose Tailscale, port 3390, tailnet only): the answer carries the tailnet URL the iPad frames.
	const remote = await codeServerHub({ port: 3390, state: mkdtempSync("/tmp/code-") + "/code.json", isDir, up: async () => true, tailnetHost: () => "mac.tail.ts.net" })({}).route("POST", "/api/code", async () => ({ path: "/w/p" }));
	assert.equal(remote.body.remote, "https://mac.tail.ts.net:3390/?folder=%2Fw%2Fp");
});
