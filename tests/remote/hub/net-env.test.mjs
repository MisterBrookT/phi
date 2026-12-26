// @area relay/pins @speed pr
// @passes-on-base the Otty sync is gone (2026-12-26): only its off switch left this test
// @passes-on-base only the waits grew (10 -> 30 s) for full-suite load; the rules are unchanged
// brook 2026-12-19 02:20 ("must never happen again"): every pi died at 19:23 and 01:40-02:02 when the proxy dropped; the hub
// ran with a hard-coded proxy port (svkit) while mls net said the proxy was elsewhere.
// The hub takes its proxy env from `sh net.sh env` (mls net), rereads it, and gives it to every session it starts (tmux -e).
// A proxy watch pushes brook once when the proxy is down (2 failed checks in a row) and once when it is back.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { startHubService } from "../../../plugins/remote/hub/hub-service.ts";
import { continueStopped, parseNetEnv, startNetEnv, startProxyWatch } from "../../../plugins/remote/hub/net-env.ts";
import { until } from "../../helpers/tui-recorder.mjs";

const token = "s".repeat(40);
const tmp = async () => realpathSync(await mkdtemp(join(tmpdir(), "phi-netenv-")));
const quiet = { transports: [], reopen: false, cover: false, watchCode: false, jobs: false };
const freePort = async () => { const p = await startRemoteHub({ token, port: 0 }); const port = p.port; await p.close(); return port; };
const listen = port => new Promise((ok, bad) => { const s = createServer(c => c.destroy()); s.once("error", bad); s.listen(port, "127.0.0.1", () => ok(s)); });
const closeServer = s => new Promise(ok => s.close(() => ok()));
const netScript = (dir, proxy) => { const f = join(dir, "net.sh"); return writeFile(f, `#!/bin/sh\necho "# mls net env test"\necho "export HTTPS_PROXY=${proxy} HTTP_PROXY=${proxy} https_proxy=${proxy} http_proxy=${proxy}"\necho "export NO_PROXY=localhost,.local no_proxy=localhost,.local"\necho "unset ALL_PROXY all_proxy"\n`).then(() => f); };

test("parseNetEnv reads export and unset lines", () => {
	const r = parseNetEnv("# c\nexport A=1 B=http://x:1\nunset C D\nexport E='q'\n");
	assert.deepEqual(r, { set: { A: "1", B: "http://x:1", E: "q" }, unset: ["C", "D"] });
});

test("the hub's proxy env comes from mls net and overrides what it inherited; without the script it keeps the inherited one and logs once", async t => {
	const dir = await tmp(); t.after(() => rm(dir, { recursive: true, force: true }));
	const env = { HOME: dir, HTTPS_PROXY: "http://127.0.0.1:1", http_proxy: "http://127.0.0.1:1", ALL_PROXY: "socks5://x" };
	const lines = [];
	const net = await startNetEnv({ script: await netScript(dir, "http://127.0.0.1:4242"), env, log: l => lines.push(l) });
	t.after(() => net.stop());
	assert.equal(env.HTTPS_PROXY, "http://127.0.0.1:4242");
	assert.equal(env.http_proxy, "http://127.0.0.1:4242");
	assert.equal(env.ALL_PROXY, undefined);
	assert.match(env.NO_PROXY, /127\.0\.0\.1/, "loopback stays direct");
	const s = net.sessionEnv();
	assert.equal(s.HTTPS_PROXY, "http://127.0.0.1:4242");
	assert.equal(s.ALL_PROXY, "", "an unset key reaches the session empty");
	assert.match(s.NO_PROXY, /127\.0\.0\.1/);

	const env2 = { HOME: dir, HTTPS_PROXY: "http://127.0.0.1:9" }, lines2 = [];
	const none = await startNetEnv({ script: join(dir, "missing.sh"), env: env2, log: l => lines2.push(l) });
	t.after(() => none.stop());
	await none.refresh(); await none.refresh();
	assert.equal(env2.HTTPS_PROXY, "http://127.0.0.1:9");
	assert.deepEqual(none.sessionEnv(), {});
	assert.equal(lines2.filter(l => /no mls net script/.test(l)).length, 1);
});

test("every session the hub starts gets mls net's proxy env (tmux -e), not the hub's stale inherited one", async t => {
	const dir = await tmp(); t.after(() => rm(dir, { recursive: true, force: true }));
	const tokenPath = join(dir, "token"); await writeFile(tokenPath, token);
	const saved = { HTTPS_PROXY: process.env.HTTPS_PROXY, https_proxy: process.env.https_proxy, HTTP_PROXY: process.env.HTTP_PROXY, http_proxy: process.env.http_proxy, NO_PROXY: process.env.NO_PROXY, no_proxy: process.env.no_proxy };
	t.after(() => { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
	process.env.HTTPS_PROXY = "http://127.0.0.1:1";
	const seen = [], port = await freePort();
	const svc = await startHubService({ ...quiet, port, tokenPath, plugins: [], hasOtty: false, net: { script: await netScript(dir, "http://127.0.0.1:4343"), watchMs: false }, spawn: async (command, args) => { seen.push(args); } });
	t.after(() => svc.close());
	assert.equal(process.env.HTTPS_PROXY, "http://127.0.0.1:4343");
	const r = await fetch(`http://127.0.0.1:${port}/api/launch`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ path: homedir() }) });
	assert.equal(r.status, 202, await r.text());
	const args = seen[0].join(" ");
	assert.match(args, /-e HTTPS_PROXY=http:\/\/127\.0\.0\.1:4343/);
	assert.match(args, /-e http_proxy=http:\/\/127\.0\.0\.1:4343/);
	assert.match(args, /-e NO_PROXY=[^ ]*127\.0\.0\.1/);
});

test("proxy watch: down (2 fails in a row) pushes once, back pushes once; no stream", async t => {
	const port = await freePort();
	let server = await listen(port);
	const pushes = [];
	const w = startProxyWatch({ proxy: () => `http://127.0.0.1:${port}`, notify: m => pushes.push(m), everyMs: 30 });
	t.after(() => { w.stop(); return closeServer(server); });
	const after = async n => { const c = w.checks; await until(() => w.checks >= c + n, 30_000, `${n} checks`); };
	await after(3);
	assert.equal(pushes.length, 0, "up: no push");
	await closeServer(server);
	await after(6);
	assert.equal(pushes.length, 1);
	assert.equal(pushes[0].title, "Proxy down");
	assert.match(pushes[0].body, new RegExp(`127\\.0\\.0\\.1:${port}`));
	assert.match(pushes[0].body, /since \d\d:\d\d/);
	server = await listen(port);
	await after(4);
	assert.equal(pushes.length, 2);
	assert.equal(pushes[1].title, "Proxy back");
	await after(3);
	assert.equal(pushes.length, 2);
});

// 2026-12-26: a session whose last retry was still ending when the proxy came back was skipped, and nothing looked at it again.
test("proxy back: a session still busy at that moment is continued once it settles; one that finished well is left alone", async t => {
	const dir = await tmp(); t.after(() => rm(dir, { recursive: true, force: true })); await mkdir(join(dir, "proj"));
	const file = (id, message) => writeFile(join(dir, "proj", `2026-12-26T00-00-00-000Z_${id}.jsonl`), `${JSON.stringify({ type: "session", id })}\n${JSON.stringify({ type: "message", message: { role: "assistant", ...message } })}\n`);
	const stopped = "0199aaaa-0000-7000-8000-000000000001", fine = "0199aaaa-0000-7000-8000-000000000002";
	await file(stopped, { stopReason: "error", errorMessage: "fetch failed" }); await file(fine, { stopReason: "stop" });
	let looks = 0; const queued = [];
	// Busy for the first looks, then settled.
	const liveSessions = () => { const busy = ++looks < 5; return [{ id: stopped, busy }, { id: fine, busy }]; };
	await continueStopped({ liveSessions, queue: (id, text) => { queued.push([id, text]); return true; } }, dir, () => {}, { everyMs: 5 });
	assert.deepEqual(queued, [[stopped, "continue"]]);
	// Never settles: the wait ends by itself.
	assert.deepEqual(await continueStopped({ liveSessions: () => [{ id: stopped, busy: true }], queue: () => true }, dir, () => {}, { waitMs: 20, everyMs: 5 }), []);
});

// brook 2026-12-19 (net-safety A, via tools): when the proxy is back, a session whose last turn ended on a network error after
// Pi's retries ran out gets ONE "continue" through the hub's queue, and finishes the turn by itself.
test("proxy back: a session stopped on a network error gets one continue and finishes its turn", async t => {
	const { piSession, say } = await import("../../helpers/pi-session.mjs");
	const { sessionHub } = await import("../../helpers/session-hub.mjs");
	const { default: registerRemote } = await import("../../../plugins/remote/index.ts");
	const { SessionManager } = await import("@earendil-works/pi-coding-agent");
	const dir = await tmp(); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token"); await writeFile(tokenPath, token);
	const proxyPort = await freePort();
	let proxy = await listen(proxyPort), up = true;
	t.after(() => closeServer(proxy));
	const saved = { HTTPS_PROXY: process.env.HTTPS_PROXY, https_proxy: process.env.https_proxy, HTTP_PROXY: process.env.HTTP_PROXY, http_proxy: process.env.http_proxy, NO_PROXY: process.env.NO_PROXY, no_proxy: process.env.no_proxy };
	t.after(() => { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
	const sessionsDir = join(dir, "sessions"), port = await freePort();
	const lines = [];
	const svc = await startHubService({ ...quiet, port, tokenPath, plugins: [], log: l => lines.push(l), net: { script: await netScript(dir, `http://127.0.0.1:${proxyPort}`), watchMs: 30, sessionsDir } });
	t.after(() => svc.close());
	const h = await piSession(t, ({ context }) => { if (!up) throw new Error("fetch failed"); return say(`ok after ${context.messages.filter(m => m.role === "user").length} user messages`); }, {
		tools: [], settings: { compaction: { enabled: false }, retry: { enabled: true, maxRetries: 1, baseDelayMs: 5 } },
		sessionManager: SessionManager.create(dir, join(sessionsDir, "proj")),
		extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [] })],
	});
	await h.session.prompt("/rc");
	await h.session.prompt("hello");  // persist the session file with one good turn
	const id = h.session.sessionManager.getSessionId(), auth = { authorization: `Bearer ${token}` };
	await until(async () => (await (await fetch(`http://127.0.0.1:${port}/api/sessions`, { headers: auth })).json()).some(s => s.id === id), 30_000, "session joins the hub");
	up = false; await closeServer(proxy);
	await h.session.prompt("do the work");
	const last = () => h.session.messages.at(-1);
	assert.equal(last().stopReason, "error", "retries ran out");
	assert.match(last().errorMessage, /fetch failed/);
	await until(() => lines.some(l => /proxy .* down since/.test(l)), 30_000, "the watch saw the proxy down");
	up = true; proxy = await listen(proxyPort);
	await until(() => last()?.role === "assistant" && last().stopReason === "stop", 30_000, "the session continued by itself");
	const users = h.session.messages.filter(m => m.role === "user").map(m => typeof m.content === "string" ? m.content : m.content.map(p => p.text).join(""));
	assert.deepEqual(users, ["hello", "do the work", "continue"]);
	assert.equal(lines.filter(l => /continued 1 session/.test(l)).length, 1, "one continue per outage");
});
