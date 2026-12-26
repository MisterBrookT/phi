// @area relay/pins @speed pr
// @passes-on-base the Otty sync is gone (2026-12-26): only its off switch left this test
// 2026-12-25 (phi and pi-x separate): an add-on updates without a phi release, and the hub kept serving the add-on's old parts
// until the next one. Rule: `phi hub renew` makes the hub serve the parts installed now; a Pi session stays listed and an open
// terminal keeps its shell. With no hub running it says so and is no error, so an add-on's update can always call it.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import WebSocket from "ws";
import { renewHub } from "../../../scripts/phi.mjs";
import { startSupervisor } from "../../helpers/hub-supervisor.mjs";
import { tmuxEnv } from "../../helpers/tmux-socket.mjs";
import { startRecordedPi, until } from "../../helpers/tui-recorder.mjs";

const cli = fileURLToPath(new URL("../../../scripts/phi.mjs", import.meta.url));
const renew = pidFile => promisify(execFile)(process.execPath, [cli, "hub", "renew"], { env: { ...process.env, PHI_HUB_PIDFILE: pidFile }, encoding: "utf8", timeout: 120_000 });

test("phi hub renew: the hub serves the add-on's new part; the session and the open terminal stay", { timeout: 180_000 }, async t => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "renew-"))), agent = join(home, ".pi/agent"), token = "t".repeat(40);
	mkdirSync(join(agent, "phi-remote"), { recursive: true }); writeFileSync(join(agent, "phi-remote/token"), token);
	// The add-on as pi-x installs itself: a folder per version, and a link that Pi's settings name.
	const link = join(home, "addon"), install = v => {
		const d = join(home, `addon-${v}`); mkdirSync(join(d, "plugins/zz"), { recursive: true });
		writeFileSync(join(d, "package.json"), JSON.stringify({ name: "zz-addon", type: "module" }));
		writeFileSync(join(d, "plugins/zz/hub.ts"), `export const hub = () => ({ route: (_m: string, p: string) => p === "/api/zz" ? { status: 200, body: "${v}" } : undefined });\n`);
		symlinkSync(d, `${link}.tmp`); renameSync(`${link}.tmp`, link);
	};
	install("v1"); writeFileSync(join(agent, "settings.json"), JSON.stringify({ packages: [link] }));
	const port = await new Promise(r => { const s = createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
	const env = { ...tmuxEnv(), HOME: home, PI_CODING_AGENT_DIR: agent, PHI_HOME: join(home, ".phi"), PHI_PROACTIVE_DIR: join(home, "proactive"), PHI_MAC_CONTROLS: join(home, "mac.json"), PHI_SHARES_PATH: join(home, "shares.json"), PHI_REMOTE_PORT: String(port), SHELL: "/bin/bash" };
	delete env.PHI_PACKAGES;
	const sup = await startSupervisor({ env, options: { transports: [], reopen: false, cover: false, jobs: false, eventCap: false } });
	const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const api = async (path, body) => (await fetch(`http://127.0.0.1:${port}${path}`, { headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) })).json();
	// In this order: the hub tells the terminal host to quit through a socket in `home`.
	t.after(async () => { await api("/api/term/quit", {}).catch(() => {}); await sup.stop(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }); });
	assert.equal(await api("/api/zz"), "v1");

	const pi = await startRecordedPi({ env: { PHI_REMOTE_AUTOSTART: "1", PHI_REMOTE_PORT: String(port) }, beforeStart: h => { mkdirSync(join(h, ".pi/agent/phi-remote"), { recursive: true }); writeFileSync(join(h, ".pi/agent/phi-remote/token"), token); } });
	t.after(() => pi.stop());
	const id = pi.runtime.session.sessionManager.getSessionId(), listed = async () => (await api("/api/sessions")).some(s => s.id === id);
	await until(listed, 20_000, "the session on the hub");

	const tab = await api("/api/term/tabs", { cwd: "/tmp" });
	const typed = async (line, want) => {
		const ws = new WebSocket(`ws://127.0.0.1:${port}/api/term/ws/${tab.id}?from=-1&token=${token}`); let out = "";
		ws.on("message", m => { out += m; }); await new Promise((ok, bad) => { ws.once("open", ok); ws.once("error", bad); });
		ws.send(JSON.stringify({ t: "i", d: line }));
		await until(() => want.test(out), 15_000, `${want} in the terminal: ${out}`).finally(() => ws.terminate());
	};
	await typed("X=kept-shell; echo before-$((1+1))\r", /before-2/);

	install("v2");
	assert.equal(await api("/api/zz"), "v1", "the running hub still has the old part");
	const worker = sup.worker().pid, { stdout } = await renew(join(sup.dir, "hub-supervisor.pid"));
	assert.match(stdout, /^hub renewed in [\d.]+ s \(worker \d+ -> \d+\)\n$/);
	assert.notEqual(sup.worker().pid, worker);
	assert.equal(await api("/api/zz"), "v2", "the new part is served as soon as the command returns");
	await until(listed, 20_000, "the session back on the new worker");
	assert.deepEqual((await api("/api/term/tabs")).map(x => x.id), [tab.id], "the terminal is still open");
	await typed("echo $X-$((2+3))\r", /kept-shell-5/);
});

test("phi hub renew without a running hub is no error and signals no other process", async t => {
	const dir = mkdtempSync(join(tmpdir(), "renew-none-")), pidFile = join(dir, "hub-supervisor.pid");
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	assert.match((await renew(pidFile)).stdout, /^no hub is running/);
	const other = spawn("/bin/sleep", ["60"]); t.after(() => other.kill("SIGKILL")); // SIGUSR1 would end it
	writeFileSync(pidFile, String(other.pid));
	assert.match((await renew(pidFile)).stdout, /^no hub is running/);
	assert.equal(other.exitCode ?? other.signalCode, null);
});

// phi-personal 2026-12-26: relay.log passed 200 KB and was moved to relay.log.1 during the swap; the hub had renewed, but renew
// waited 420 s for an answer it had skipped, and a false alert went out. The answer counts on either side of the move.
for (const [where, answerFirst, grow] of [["the new log", false, 0], ["a new log already longer than the old one", false, 9000], ["the moved log", true, 0]]) {
	test(`phi hub renew finds the answer when the log is rotated meanwhile: in ${where}`, async t => {
		const dir = mkdtempSync(join(tmpdir(), "renew-rotate-")), pidFile = join(dir, "hub-supervisor.pid"), log = join(dir, "relay.log");
		writeFileSync(log, "2026-12-26T00:00:00.000Z pid=1 an older line\n".repeat(100));
		// Stands in for the supervisor: same process name, answers SIGUSR1 in the log and rotates it.
		const code = `const fs = require("node:fs"), log = ${JSON.stringify(log)};
			const answer = () => fs.appendFileSync(log, new Date().toISOString() + " pid=" + process.pid + " hub-service hub handoff 11 -> 22 in 0 ms\\n");
			process.on("SIGUSR1", () => { if (${answerFirst}) answer(); fs.renameSync(log, log + ".1"); fs.writeFileSync(log, "x".repeat(${grow}) + "\\n"); if (!${answerFirst}) answer(); });
			setInterval(() => {}, 1000); console.log("ready");`;
		const sup = spawn(process.execPath, ["-e", code], { argv0: join(dir, "phi-hub-ab12"), stdio: ["ignore", "pipe", "inherit"] });
		t.after(() => { sup.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
		await new Promise(r => sup.stdout.once("data", r)); writeFileSync(pidFile, String(sup.pid));
		assert.deepEqual(await renewHub({ pidFile, timeoutMs: 3000 }), { ok: true, text: "hub renewed in 0.0 s (worker 11 -> 22)" });
	});
}
