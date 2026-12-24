// @area tools @speed pr
// tools 2026-12-24: a test script's cleanup stopped brook's live tmux server (14 sessions), because tmux falls back to
// /tmp/tmux-<uid> when TMUX_TMPDIR is gone. Rule: no test process can reach a live tmux server. Only a fake tmux runs here:
// it writes down its arguments, so "refused" means the fake was never called.
import "./hermetic.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { tmuxServer } from "../../plugins/core/tmux-server.ts";

const here = import.meta.dirname, url = p => JSON.stringify(new URL(p, import.meta.url).href);
/** Run `code` in a fresh hermetic process whose only tmux is the fake; -> its exit, output and the calls the fake got. */
function child(code, env = {}) {
	const dir = mkdtempSync(join(tmpdir(), "g-")), bin = join(dir, "bin"), calls = join(dir, "calls"), file = join(dir, "run.mjs");
	mkdirSync(bin); writeFileSync(join(bin, "tmux"), `#!/bin/sh\necho "$*" >> '${calls}'\n`); chmodSync(join(bin, "tmux"), 0o755);
	writeFileSync(file, `import { spawnSync } from "node:child_process"; import { rmSync, symlinkSync, mkdirSync, writeFileSync } from "node:fs"; import { dirname, join } from "node:path";
import { testTmux, stopTmux } from ${url("./tmux-socket.mjs")}; import { tmuxServer } from ${url("../../plugins/core/tmux-server.ts")}; import { launchCommand } from ${url("../../plugins/core/launch.ts")};
const dir = ${JSON.stringify(dir)}, run = (...a) => { const r = spawnSync("tmux", a, { encoding: "utf8" }); console.log(r.status, r.stderr.trim()); };
${code}\n`);
	const clean = { ...process.env, PATH: `${bin}:/usr/bin:/bin`, ...env }; for (const k of ["PHI_HERMETIC", "PHI_TMUX_SOCKET"]) if (!(k in env)) delete clean[k];
	const r = spawnSync(process.execPath, ["--import", join(here, "hermetic.mjs"), file], { encoding: "utf8", env: clean, timeout: 20_000 });
	return { status: r.status, out: r.stdout + r.stderr, calls: existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [] };
}
const live = `/tmp/tmux-${process.getuid()}/phi-hub`;

test("the outage: stopping a server whose temp folder is gone sends tmux nothing", () => {
	const r = child(`const s = testTmux(); rmSync(dirname(s.socket), { recursive: true }); s.stop();`);
	assert.notEqual(r.status, 0); assert.match(r.out, /folder is gone/); assert.deepEqual(r.calls, []);
});
test("the old cleanup, by name with a deleted TMUX_TMPDIR, is refused", () => {
	const r = child(`process.env.TMUX_TMPDIR = join(dir, "gone"); run("-L", "phi-hub", "kill-server"); run("-Lphi-hub", "kill-server"); run("kill-server");`);
	assert.equal(r.out.match(/^97 tmux guard: refused/gm)?.length, 3, r.out); assert.deepEqual(r.calls, []);
});
test("the live socket's path is refused, plainly, through a link, or in a folder like tmux's own", () => {
	const r = child(`run("-S", ${JSON.stringify(live)}, "kill-server"); symlinkSync(${JSON.stringify(live)}, join(dir, "link")); run("-S", join(dir, "link"), "kill-server");
symlinkSync(${JSON.stringify(live.replace("/phi-hub", ""))}, join(dir, "folder")); run("-S", join(dir, "folder", "other"), "kill-server"); run("-S", join(dir, "phi-hub"), "kill-server"); run("-S", join(dir, "nowhere", "s"), "kill-server");
try { stopTmux(${JSON.stringify(live)}); console.log("REACHED"); } catch (e) { console.log(e.message); }`);
	assert.equal(r.out.match(/^97 tmux guard: refused/gm)?.length, 5, r.out); assert.doesNotMatch(r.out, /REACHED/); assert.deepEqual(r.calls, []);
});
test("product code in a test process without PHI_TMUX_SOCKET refuses instead of using the live server", () => {
	const r = child(`delete process.env.PHI_TMUX_SOCKET; for (const f of [() => tmuxServer(), () => launchCommand("/x", "1", false, { name: "n" })]) try { f(); console.log("REACHED"); } catch (e) { console.log(e.message); }`);
	assert.equal(r.out.match(/PHI_TMUX_SOCKET is not set in a test process/g)?.length, 2, r.out); assert.doesNotMatch(r.out, /REACHED/);
});
test("a test's own server is reached by its full path, and stopped by it", () => {
	const r = child(`const s = testTmux(); s.tmux("new-session", "-d"); writeFileSync(s.socket, ""); s.stop(); console.log("SOCK " + s.socket); const l = launchCommand("/x", "1", false, { name: "n" }); run(...l.args); console.log("MAIN " + process.env.PHI_TMUX_SOCKET);`);
	assert.equal(r.status, 0, r.out); const sock = /SOCK (.*)/.exec(r.out)[1], main = /MAIN (.*)/.exec(r.out)[1];
	assert.equal(r.calls[0], `-S ${sock} -f /dev/null new-session -d`); assert.equal(r.calls[1], `-S ${sock} kill-server`); assert.ok(r.calls[2].startsWith(`-S ${main} -f /dev/null new-session -d -s n`), r.calls[2]);
});
test("the upgrade check: its own tmux calls and its scratch Pi use the one socket in its scratch folder", () => {
	const r = child(`const { upgradeCheck } = await import(${url("../../scripts/upgrade-check.mjs")}); const { readdirSync, readFileSync } = await import("node:fs"); const { tmpdir } = await import("node:os");
mkdirSync(join(dir, "from")); mkdirSync(join(dir, "to")); await upgradeCheck({ from: join(dir, "from"), to: join(dir, "to"), stepMs: { start: 1 }, log: () => {} });
const s = readdirSync(tmpdir()).find(n => n.startsWith("phi-upgrade-")); console.log("SCRATCH " + join(tmpdir(), s)); console.log(readFileSync(join(tmpdir(), s, "pi.sh"), "utf8"));`);
	const scratch = /SCRATCH (.*)/.exec(r.out)?.[1]; assert.ok(scratch, r.out);
	assert.ok(r.out.includes(`export PHI_TMUX_SOCKET='${scratch}/s'`), r.out);
	assert.ok(r.calls.length >= 2 && r.calls.every(c => c.startsWith(`-S ${scratch}/s `)), r.calls.join("\n")); assert.match(r.calls.at(-1), /kill-server$/);
});
test("outside tests the server is the same as before; PHI_TMUX_SOCKET moves it", () => {
	assert.deepEqual(tmuxServer(undefined, {}), ["-L", "phi-hub"]); assert.deepEqual(tmuxServer("phi", {}), ["-L", "phi"]);
	assert.deepEqual(tmuxServer(undefined, { PHI_TMUX_SOCKET: "/a/b" }), ["-S", "/a/b"]); assert.deepEqual(tmuxServer("phi", { PHI_TMUX_SOCKET: "/a/b" }), ["-S", "/a/phi"]);
});
