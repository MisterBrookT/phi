// @area relay/pins @speed pr
// brook 2026-12-26: Phi runs its sessions on its own, with no link to Otty. Before, a new, resumed, woken or reopened session also
// got an Otty tab, which could take the focus or be missing.
// Rule: with Otty open and with Otty closed, New session, Resume, a wake from another process and the reopening after a Mac restart
// each start one Pi in Phi's tmux, and none of them runs Otty's command, asks for the front app or opens an app.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { testTmux } from "../../helpers/tmux-socket.mjs";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { startHubService } from "../../../plugins/remote/hub/hub-service.ts";
import { defaultReopenDeps, reopenAfterBoot } from "../../../plugins/remote/mac/reopen.ts";

const token = "o".repeat(40), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const hasTmux = spawnSync("tmux", ["-V"]).status === 0;
const until = async (ok, what) => { for (let i = 0; i < 200; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 50)); } assert.fail(what); };

for (const otty of ["open", "closed"]) {
	test(`Otty ${otty}: new, resume, wake and reopen start one Pi each and never call it`, { skip: !hasTmux && "tmux is not installed" }, async t => {
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "no-otty-"))), bin = join(dir, "bin"), calls = join(dir, "calls"), pis = join(dir, "pis"), socket = `no-otty-${otty}`, server = testTmux(t, socket);
		mkdirSync(bin);
		const put = (name, text) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755); };
		for (const name of ["otty", "otty-cli", "lsappinfo", "osascript", "open"]) put(name, `#!/bin/sh\necho "${name} $*" >> '${calls}'\n${otty === "open" ? `echo '{"data":[{"id":"w_1","active":true,"focused":true}]}'` : "exit 1"}\n`);
		// It writes the arguments it was started with, and stays.
		put("pi", `#!/usr/bin/env node\nrequire("node:fs").appendFileSync(${JSON.stringify(pis)}, "pi " + process.argv.slice(2).join(" ") + "\\n"); setTimeout(() => {}, 600000);\n`);
		const path = process.env.PATH; process.env.PATH = `${bin}${delimiter}${path}`; t.after(() => { process.env.PATH = path; });

		const sessions = join(process.env.PI_CODING_AGENT_DIR, "sessions", `--${otty}--`), cwd = join(homedir(), `work-${otty}`); mkdirSync(sessions, { recursive: true }); mkdirSync(cwd, { recursive: true });
		const session = id => { const f = join(sessions, `2026_${id}.jsonl`); writeFileSync(f, `${JSON.stringify({ type: "session", id, cwd })}\n${JSON.stringify({ type: "message", message: { role: "user", content: "x" } })}\n`); return f; };
		const old = session(`old-${otty}`), asleep = session(`asleep-${otty}`), before = session(`before-${otty}`);

		const probe = await startRemoteHub({ token, port: 0 }), port = probe.port; await probe.close();
		const tokenPath = join(dir, "token"); writeFileSync(tokenPath, token);
		const hub = await startHubService({ transports: [], reopen: false, cover: false, watchCode: false, jobs: false, port, tokenPath, plugins: [], tmuxSocket: socket, net: { script: false, watchMs: false } });
		t.after(() => hub.close());
		const post = async (route, body) => { const r = await fetch(`http://127.0.0.1:${port}${route}`, { method: "POST", headers, body: JSON.stringify(body) }); assert.equal(r.status, 202, `${route}: ${await r.text()}`); };
		const started = () => existsSync(pis) ? readFileSync(pis, "utf8").trim().split("\n") : [];

		await post("/api/launch", { path: cwd });
		await until(() => started().length === 1, "New session starts a Pi");
		await post("/api/resume", { path: old });
		await until(() => started().some(a => a.includes(old)), "Resume starts a Pi on the file");
		// Another process: phi-personal's wake calls launchPi as it did before this change.
		const other = join(dir, "wake.mjs"), tokenFile = join(process.env.PI_CODING_AGENT_DIR, "phi-remote", "token"); mkdirSync(join(tokenFile, ".."), { recursive: true }); writeFileSync(tokenFile, token);
		writeFileSync(other, `import { launchPi } from ${JSON.stringify(new URL("../../../plugins/core/launch.ts", import.meta.url).href)};\nawait launchPi(${JSON.stringify(cwd)}, "1", { session: ${JSON.stringify(asleep)}, focus: false, socket: ${JSON.stringify(socket)} });\n`);
		const code = await new Promise(ok => spawn(process.execPath, [other], { env: { ...process.env, PHI_REMOTE_PORT: String(port) }, stdio: ["ignore", "ignore", "inherit"] }).once("exit", ok));
		assert.equal(code, 0); await until(() => started().some(a => a.includes(asleep)), "the wake starts a Pi");
		// A Mac restart: one session was open before this boot.
		const run = join(dir, "run"), boot = Date.now() - 60_000, at = boot - 60_000; mkdirSync(run);
		writeFileSync(join(run, "registered.json"), JSON.stringify({ at, ids: [`before-${otty}`], sessions: [{ id: `before-${otty}`, name: "back" }] })); utimesSync(join(run, "registered.json"), at / 1000, at / 1000);
		const deps = { ...defaultReopenDeps({ socket, dir: run, boot, sessionsDir: join(sessions, ".."), logFile: join(dir, "reopen.log") }), mode: () => "reopen", sleep: async () => {}, load: () => 0 };
		await reopenAfterBoot(deps); await reopenAfterBoot(deps);
		await until(() => started().some(a => a.includes(before)), "the reopened session has a Pi");

		await new Promise(r => setTimeout(r, 500)); // the tabs came after the start, not before it
		assert.equal(started().length, 4, started().join("\n"));
		assert.equal(server.tmux("list-sessions", "-F", "#{session_name}").split("\n").length, 4);
		assert.equal(existsSync(calls) ? readFileSync(calls, "utf8") : "", "", "nothing asked Otty or the front app");
	});
}
