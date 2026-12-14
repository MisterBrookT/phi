// @area relay/pins @speed commit
// brook 11-10 ("#1 yes", Phi low-risk cuts): one line per phone/web request (ts, method, path, status, ms)
// to ~/.phi/remote/access.log, rotated around 5 MB. No bodies, no tokens.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { logAccess } from "../../../plugins/remote/hub/access-log.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

test("one line per request, no token or query, rotates past the limit", () => {
	const d = mkdtempSync(join(tmpdir(), "acc-")), f = join(d, "access.log");
	logAccess({ method: "GET", path: "/api/foryou?token=SECRET", status: 200, ms: 12.4 }, f);
	const line = JSON.parse(readFileSync(f, "utf8").trim());
	assert.deepEqual(Object.keys(line), ["ts", "method", "path", "status", "ms"]);
	assert.equal(line.path, "/api/foryou"); assert.equal(line.ms, 12);
	assert.doesNotMatch(readFileSync(f, "utf8"), /SECRET/);
	writeFileSync(f, "x".repeat(6_000_000));
	logAccess({ method: "GET", path: "/", status: 200, ms: 1 }, f);
	assert.ok(existsSync(f + ".1"), "old log kept once");
	assert.equal(readFileSync(f, "utf8").trim().split("\n").length, 1);
});

test("the hub logs each request", async () => {
	const d = mkdtempSync(join(tmpdir(), "acc-hub-")), f = join(d, "access.log"), token = "t".repeat(32);
	const hub = await startRemoteHub({ token, port: 0, home: d, plugins: [], accessLog: f });
	try {
		await (await fetch(`http://127.0.0.1:${hub.port}/api/sessions?token=${token}`)).text();
		await (await fetch(`http://127.0.0.1:${hub.port}/api/nope`)).text();
		for (let i = 0; i < 20 && !existsSync(f); i++) await new Promise(r => setTimeout(r, 20));
		const lines = readFileSync(f, "utf8").trim().split("\n").map(l => JSON.parse(l));
		assert.deepEqual(lines.map(l => [l.method, l.path, l.status]), [["GET", "/api/sessions", 200], ["GET", "/api/nope", 401]]);
		assert.doesNotMatch(readFileSync(f, "utf8"), /tttt/);
	} finally { await hub.close(); }
});

// brook 12-12: the deploy gate's test hubs wrote ~1800 lines a run into the live ~/.phi/remote/access.log, and a release
// rollback was blamed on page traffic that was really those tests. Rule: the log lives under PHI_HOME (tests get their own).
test("a hub with no accessLog option logs under PHI_HOME, never the live home", async () => {
	const d = mkdtempSync(join(tmpdir(), "acc-home-")), token = "t".repeat(32), saved = process.env.PHI_HOME;
	process.env.PHI_HOME = d;
	const hub = await startRemoteHub({ token, port: 0, home: d, plugins: [] });
	try { await (await fetch(`http://127.0.0.1:${hub.port}/api/sessions?token=${token}`)).text(); await new Promise(r => setTimeout(r, 50)); }
	finally { await hub.close(); if (saved === undefined) delete process.env.PHI_HOME; else process.env.PHI_HOME = saved; }
	assert.match(readFileSync(join(d, "remote/access.log"), "utf8"), /"\/api\/sessions"/);
});
