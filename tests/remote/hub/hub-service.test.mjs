// @area relay/pins @speed pr
// @passes-on-base sessions without Otty 2026-12-26: only the switch that kept Otty out of this test is gone
// brook 11-10: "can we use a wifi here? so that every session just connects to it?" and "pls do it".
// The phone hub runs as its own always-on service (plugins/remote/hub/hub-service.ts, `phi-hub` in mackit). Sessions only connect to it;
// they never host it.
import test from "node:test";
import { testTmux, tmuxEnv } from "../../helpers/tmux-socket.mjs";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, delimiter } from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { startHubService, serviceEnv } from "../../../plugins/remote/hub/hub-service.ts";
import registerRemote from "../../../plugins/remote/index.ts";
import { piSession, say } from "../../helpers/pi-session.mjs";

const token = "s".repeat(40);
const hasTmux = spawnSync("tmux", ["-V"]).status === 0;
const freePort = async () => { const p = await startRemoteHub({ token, port: 0 }); const port = p.port; await p.close(); return port; };
const tmp = async () => realpathSync(await mkdtemp(join(tmpdir(), "phi-hubsvc-")));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const quiet = { transports: [], reopen: false, cover: false, watchCode: false, jobs: false };

test("the service gives phone-launched sessions a full PATH with otty and pi, whatever thin PATH launchd started it with", async t => {
	const dir = await tmp(); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const env = serviceEnv({ PATH: "/usr/bin:/bin", HOME: dir });
	const parts = env.PATH.split(delimiter);
	for (const p of ["/opt/homebrew/bin", join(dir, ".local/bin"), "/usr/bin", "/bin"]) assert.ok(parts.includes(p), `PATH has ${p}`);
	assert.ok(parts.some(p => p.endsWith("/.phi/bin")), "PATH has the otty shim dir");
	assert.equal(env.LANG, "en_US.UTF-8");
	assert.match(env.no_proxy, /127\.0\.0\.1/);

	const tokenPath = join(dir, "token"); await writeFile(tokenPath, token);
	const seen = [];
	const port = await freePort();
	const saved = process.env.PATH; process.env.PATH = "/usr/bin:/bin";
	t.after(() => { process.env.PATH = saved; });
	const svc = await startHubService({ ...quiet, port, tokenPath, plugins: [], spawn: async (command, args) => { seen.push({ command, args, PATH: process.env.PATH }); } });
	t.after(() => svc.close());
	const r = await fetch(`http://127.0.0.1:${port}/api/launch`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ path: homedir() }) });
	assert.equal(r.status, 202, await r.text());
	assert.equal(seen.length, 1);
	assert.ok(seen[0].PATH.split(delimiter).includes("/opt/homebrew/bin"), "pi is found");
	assert.match(seen[0].args.join(" "), /PHI_REMOTE_AUTOSTART=1 node .*"\$\(command -v pi\)"/);
});

// brook 2026-12-18 (#72 failed): only the hub starts Phi's tmux server, so no terminal app is responsible for it. It starts
// it on boot, keeps it with no sessions (exit-empty off), and other Mac processes ask for it with POST /api/tmux.
test("the hub starts and keeps its tmux server; POST /api/tmux ensures one for callers outside the hub", { skip: !hasTmux && "tmux is not installed" }, async t => {
	const dir = await tmp(), socket = "hub-a", other = "hub-b", server = testTmux(t, socket), second = testTmux(t, other);
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token"); await writeFile(tokenPath, token);
	const port = await freePort();
	const svc = await startHubService({ ...quiet, port, tokenPath, plugins: [], tmuxSocket: socket });
	t.after(() => svc.close());
	const post = body => fetch(`http://127.0.0.1:${port}/api/tmux`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
	const up = s => { try { s.tmux("show-options", "-g", "exit-empty"); return true; } catch { return false; } };
	assert.ok(up(server), "the server runs with no sessions");
	assert.match(server.tmux("show-options", "-g", "exit-empty"), /off/);
	// brook 12-19: extended keys on (Pi docs/tmux.md), so Shift/Alt+Enter reach Pi; ensuring again never grows terminal-features.
	const opt = (...a) => server.tmux("show-options", "-s", ...a);
	assert.match(opt("extended-keys"), /extended-keys on/);
	assert.match(opt("extended-keys-format"), /csi-u/);
	// 2026-12-26: tmux 3.8 has the mouse on by default and takes the drag, so text selected in the page was not copied.
	server.tmux("set-option", "-g", "mouse", "on");
	assert.equal((await post({ socket })).status, 200, "ensuring a running server again is fine");
	assert.match(server.tmux("show-options", "-g", "mouse"), /mouse off/);
	assert.equal(opt("terminal-features").split("\n").filter(l => l.includes("extkeys")).length, 1);
	// 12-19: a server keeps its start cwd for life; started in a release folder, it kept that release from pruning. It starts in $HOME.
	const pid = server.tmux("display-message", "-p", "#{pid}");
	const cwd = execFileSync("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"], { encoding: "utf8" }).split("\n").find(l => l.startsWith("n"))?.slice(1);
	assert.equal(realpathSync(cwd), realpathSync(homedir()), "the tmux server runs in $HOME, not a release folder");
	assert.equal((await post({ socket: "../x" })).status, 400);
	assert.equal((await post({ socket: other })).status, 200);
	assert.ok(up(second));
});

test("the token comes from its file, and the service hosts hub plugins; one crashing plugin never kills it", async t => {
	const dir = await tmp(); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token"); await writeFile(tokenPath, token);
	const port = await freePort();
	const plugins = [
		{ name: "throws-on-import", load: async () => { throw new Error("boom import"); } },
		{ name: "throws-on-start", load: async () => ({ hub: () => { throw new Error("boom start"); } }) },
		{ name: "throws-in-hooks", load: async () => ({ hub: () => ({ initial: () => { throw new Error("boom initial"); }, summary: () => { throw new Error("boom summary"); }, route: () => { throw new Error("boom route"); } }) }) },
		{ name: "demo", load: async () => ({ hub: () => ({ route: (m, p) => p === "/api/demo" ? { status: 200, body: { ok: 1 } } : undefined }) }) },
	];
	const logs = [];
	const svc = await startHubService({ ...quiet, port, tokenPath, plugins, log: s => logs.push(s) });
	t.after(() => svc.close());
	const base = `http://127.0.0.1:${port}`, auth = { authorization: `Bearer ${token}` };
	assert.equal((await fetch(`${base}/api/sessions`, { headers: auth })).status, 200);
	const put = await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, messages: [] }) });
	assert.equal(put.status, 200, await put.text());
	assert.equal((await (await fetch(`${base}/api/sessions`, { headers: auth })).json())[0].name, "s1");
	assert.deepEqual(await (await fetch(`${base}/api/demo`, { headers: auth })).json(), { ok: 1 });
	assert.ok((await fetch(`${base}/api/extras`, { headers: auth })).ok);
	assert.deepEqual(svc.loaded, ["throws-on-start", "throws-in-hooks", "demo"], "loaded = imported; a plugin that throws on start is logged and serves nothing");
	assert.ok(logs.some(l => /throws-on-import.*boom import/.test(l)) && logs.some(l => /throws-on-start.*boom start/.test(l)), logs.join("\n"));
});

// brook 2026-12-10 (repo split): a hub part may come from an installed package (Pi settings `packages`), not only the base.
test("the real service entry loads every plugins/*/hub.ts (an installed package's) and mac-controls, and --check passes", async t => {
	const home = await tmp(); t.after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));
	await mkdir(join(home, ".pi/agent/phi-remote"), { recursive: true });
	await writeFile(join(home, ".pi/agent/phi-remote/token"), token);
	const port = await freePort();
	const pkg = join(home, "pkg"); await mkdir(join(pkg, "plugins/extra"), { recursive: true });
	await writeFile(join(pkg, "package.json"), JSON.stringify({ name: "phi-extra" }));
	await writeFile(join(pkg, "plugins/extra/hub.ts"), `export const hub = () => ({ route: (method, path) => path === "/api/extra" ? { status: 200, body: {} } : undefined });\nexport const relay = path => path === "/api/extra";\n`);
	await mkdir(join(home, ".pi/agent"), { recursive: true }); await writeFile(join(home, ".pi/agent/settings.json"), JSON.stringify({ packages: ["../../pkg"] }));
	const env = { ...tmuxEnv(), PATH: "/usr/bin:/bin", HOME: home, PHI_HOME: join(home, ".phi"), PHI_PROACTIVE_DIR: join(home, "proactive"), PHI_MAC_CONTROLS: join(home, "mac.json"), PHI_REMOTE_PORT: String(port) };
	const script = `import { startHubService } from ${JSON.stringify(new URL("../../../plugins/remote/hub/hub-service.ts", import.meta.url).pathname)};
const s = await startHubService({ port: Number(process.env.PHI_REMOTE_PORT), transports: [], reopen: false, cover: false, watchCode: false });
console.log("LOADED " + s.loaded.join(","));`;
	const child = spawn(process.execPath, ["--input-type=module", "-e", script], { env, stdio: ["ignore", "pipe", "pipe"] });
	t.after(() => child.kill("SIGKILL"));
	let out = ""; child.stdout.on("data", d => out += d); child.stderr.on("data", d => out += d);
	for (let i = 0; i < 200 && !/LOADED/.test(out); i++) await sleep(50);
	assert.match(out, /LOADED accounts,extra,mac-controls,open-quickly,inspector,settings,model-roles,gateway,groups,code/, out); // brook 2026-12-11: question's hub.ts moved to phi-personal; 12-18 Open Quickly scopes
	const auth = { authorization: `Bearer ${token}` };
	for (const p of ["/api/extra", "/api/mac"]) assert.equal((await fetch(`http://127.0.0.1:${port}${p}`, { headers: auth })).status, 200, p);
	const check = spawn(process.execPath, [new URL("../../../plugins/remote/hub/hub-service.ts", import.meta.url).pathname, "--check"], { env, stdio: "ignore" });
	assert.equal(await new Promise(r => check.on("exit", r)), 0, "--check is healthy");
});

test("a session only connects: it never hosts the hub, and it comes back by itself after the hub restarts", async t => {
	const dir = await tmp(); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token"); await writeFile(tokenPath, token);
	const port = await freePort(), base = `http://127.0.0.1:${port}`, auth = { authorization: `Bearer ${token}` };
	const h = await piSession(t, () => say("ok"), { tools: [], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [] })] });
	await h.session.prompt("/rc");
	const id = h.session.sessionManager.getSessionId();
	await sleep(1500);
	await assert.rejects(fetch(`${base}/api/sessions`, { headers: auth, signal: AbortSignal.timeout(500) }), "no session hosted a hub");
	const listed = async () => { try { return (await (await fetch(`${base}/api/sessions`, { headers: auth })).json()).some(s => s.id === id); } catch { return false; } };
	const within = async ms => { const end = Date.now() + ms; while (Date.now() < end) { if (await listed()) return true; await sleep(100); } return false; };
	let svc = await startHubService({ ...quiet, port, tokenPath, plugins: [] });
	assert.ok(await within(4000), "the session joins the service");
	await svc.close();
	await sleep(1500);
	await assert.rejects(fetch(`${base}/api/sessions`, { headers: auth, signal: AbortSignal.timeout(500) }), "still no session hosts after the hub went away");
	svc = await startHubService({ ...quiet, port, tokenPath, plugins: [] });
	t.after(() => svc.close());
	assert.ok(await within(4000), "the session re-registers after the restart (404 -> PUT)");
});


// brook 2026-11-23 ("the connection is flaky"): an old supervisor outlived its svkit job and kept port 8787, so the new one
// crash-looped on EADDRINUSE every 7 s. Newest supervisor wins: it stops the recorded older one, then records itself.
test("hub supervisor: the newest stops the recorded older one and records its own pid", { timeout: 120_000 }, async t => {
	const { mkdtempSync, readFileSync, writeFileSync, symlinkSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const { spawn } = await import("node:child_process");
	const { crateBinary } = await import("../../../plugins/remote/hub/rust-bin.ts");
	const bin = await crateBinary("phi-hub");
	const dir = mkdtempSync(join(tmpdir(), "sup-")), file = join(dir, "hub-supervisor.pid"), live = join(dir, "live");
	symlinkSync(new URL("../../..", import.meta.url).pathname, live);
	// The worker: a stand-in that says "up" and lives until stopped.
	const worker = [process.execPath, "-e", "process.send({type:'up'}); process.on('message', m => m.type === 'stop' && process.exit(0)); setInterval(() => {}, 1e6)"];
	const sup = () => spawn(bin, ["--pidfile", file, "--log", join(dir, "relay.log"), "--live", live, "--", ...worker], { stdio: "ignore" });
	const gone = p => new Promise(r => { if (p.exitCode !== null) r(); else p.once("exit", () => r()); });
	const until = async f => { for (let i = 0; i < 200 && !f(); i++) await new Promise(r => setTimeout(r, 50)); return f(); };
	const a = sup(); t.after(() => a.kill("SIGKILL"));
	assert.ok(await until(() => { try { return readFileSync(file, "utf8") === String(a.pid); } catch { return false; } }), "the first records itself");
	const b = sup(); t.after(() => b.kill("SIGKILL"));
	await gone(a);
	assert.ok(await until(() => readFileSync(file, "utf8") === String(b.pid)), "the newest records itself after stopping the older one");
	// A recorded pid that is not a hub supervisor (pid reuse) is left alone.
	const other = spawn("sleep", ["30"]); t.after(() => other.kill());
	b.kill("SIGTERM"); await gone(b);
	writeFileSync(file, String(other.pid));
	const c = sup(); t.after(() => c.kill("SIGKILL"));
	assert.ok(await until(() => readFileSync(file, "utf8") === String(c.pid)));
	assert.equal(other.exitCode, null, "a process that is not a hub supervisor is not stopped");
	c.kill("SIGTERM"); await gone(c);
});

// brook 11-25 ("the hub goes first"): the hub raises its own priority; test runs lower theirs (test-run.mjs yieldToHub).
test("the hub asks for more: out of background QoS, throughput/latency tier 0 (no root needed); test runs ask for less", async () => {
	const { hubPriorityArgs } = await import("../../../plugins/remote/hub/hub-service.ts");
	assert.deepEqual(hubPriorityArgs(42), ["-B", "-t", "0", "-l", "0", "-p", "42"]);
	assert.match(await readFile(new URL("../../../plugins/remote/hub/hub-service.ts", import.meta.url), "utf8"), /raiseHubPriority\(log\);\n\tif \(process\.argv\.includes\("--worker"\)/, "supervisor and worker both raise");
	if (process.platform === "darwin") {
		const { spawnSync } = await import("node:child_process");
		const p = spawn("sleep", ["5"]);
		try { assert.equal(spawnSync("taskpolicy", hubPriorityArgs(p.pid)).status, 0, "works without root"); } finally { p.kill(); }
	}
});

// brook 2026-12-09 (refactor phase 2b): "move the hub's usage poll into account/hub.ts". A plugin's hub.ts may export `job`,
// a background job the service starts once and stops on close; the service itself names no feature's job.
test("the service starts each plugin's job once and stops it on close; jobs: false starts none", async t => {
	const dir = await tmp(); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token"); await writeFile(tokenPath, token);
	const events = [];
	const plugins = [{ name: "poller", load: async () => ({ hub: () => ({}), job: log => { events.push("start"); log("job up"); return () => events.push("stop"); } }) }];
	const logs = [];
	const svc = await startHubService({ ...quiet, jobs: undefined, port: await freePort(), tokenPath, plugins, log: s => logs.push(s) });
	assert.deepEqual(events, ["start"]);
	assert.ok(logs.includes("job up"));
	await svc.close();
	assert.deepEqual(events, ["start", "stop"]);
	const off = await startHubService({ ...quiet, port: await freePort(), tokenPath, plugins });
	await off.close();
	assert.deepEqual(events, ["start", "stop"], "jobs: false starts none");
});

// 12-30: the hub's tmux server passed the worker's compile cache on to every session and test run, 8 GB in 9 days.
test("what the hub starts does not get its compile cache", async t => {
	const dir = await tmp(); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token"); await writeFile(tokenPath, token);
	const before = process.env.NODE_COMPILE_CACHE; process.env.NODE_COMPILE_CACHE = join(dir, "cache");
	t.after(() => { if (before === undefined) delete process.env.NODE_COMPILE_CACHE; else process.env.NODE_COMPILE_CACHE = before; });
	let seen = "not started";
	const plugins = [{ name: "demo", load: async () => ({ hub: () => ({}), job: () => { seen = execFileSync(process.execPath, ["-p", "process.env.NODE_COMPILE_CACHE"], { encoding: "utf8" }).trim(); return () => {}; } }) }];
	const svc = await startHubService({ ...quiet, port: await freePort(), tokenPath, plugins, jobs: undefined });
	await svc.close(); assert.equal(seen, "undefined");
});

// phi-perf 12-20: the hub worker sat at ~575 MB footprint (peak 910 MB) with Node's default heap sizing. It runs with an
// explicit old-space limit (V8 then sizes the heap to what is live), on top of whatever node flags the service has. And the
// supervisor is the Rust binary apps/phi-hub (Node held 104 MB for it): the worker command it is given carries the flags.
test("the hub worker runs with Phi's heap limits, under the Rust supervisor", async () => {
	const { supervisorArgs, HUB_NODE_FLAGS, hubWorkerEnv } = await import("../../../plugins/remote/hub/hub-service.ts");
	assert.ok(HUB_NODE_FLAGS.some(f => /^--max-old-space-size=\d+$/.test(f)));
	const args = supervisorArgs({ root: "/h/.phi/releases/r1", code: "c0de", dir: "/h/.pi/agent/phi-remote", execPath: "/bin/node", execArgv: ["--x"] });
	assert.deepEqual(args, ["--pidfile", "/h/.pi/agent/phi-remote/hub-supervisor.pid", "--log", "/h/.pi/agent/phi-remote/relay.log", "--live", "/h/.phi/live", "--code", "c0de", "--",
		"/bin/node", "--x", ...HUB_NODE_FLAGS, "{root}/plugins/remote/hub/hub-service.ts", "--worker"]);
	assert.equal(hubWorkerEnv({ HOME: "/h" }).NODE_COMPILE_CACHE, "/h/.phi/cache/node-compile");
	assert.match(await readFile(new URL("../../../plugins/remote/hub/hub-service.ts", import.meta.url), "utf8"), /process\.execve!\(bin/, "the service execs the supervisor binary: no Node stays resident");
});
