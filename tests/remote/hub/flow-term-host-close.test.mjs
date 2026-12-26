// @area relay/pins @speed commit
// 2026-12-26 (found while looking at the flaky swap test): closing a tab only sent SIGHUP. A program that ignores it kept
// its tab open for good, so the host never swapped to a new release, and the program outlived a host that stopped.
// Rule: a closed tab goes away even when its program ignores SIGHUP (SIGKILL after PHI_TERM_KILL_MS), and a host that
// stops takes such a program with it. A program that ends on SIGHUP still gets that time to finish.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startHost } from "../../helpers/term-host.mjs";

const call = (socketPath, path, method, body = {}) => new Promise((ok, bad) => {
	const r = request({ socketPath, path, method, headers: { "content-type": "application/json" } }, res => { let b = ""; res.on("data", c => { b += c; }); res.on("end", () => ok(b ? JSON.parse(b) : null)); });
	r.on("error", bad); r.end(method === "POST" ? JSON.stringify(body) : undefined);
});
const until = async (f, what) => { for (const end = Date.now() + 15_000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (await f()) return; assert.fail(`timed out: ${what}`); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const setup = async (t, ms) => {
	const dir = mkdtempSync(join(tmpdir(), "phi-close-")), socket = join(dir, "t.sock"), host = await startHost(socket, { env: { PHI_TERM_KILL_MS: ms } });
	t.after(() => host.stop());
	return { dir, socket, host };
};
/** A tab whose program ignores SIGHUP; resolves with its pid once the trap is set. */
const stubborn = async (t, dir, socket) => {
	const f = join(dir, "pid");
	const tab = await call(socket, "/api/term/tabs", "POST", { cmd: `trap '' HUP; echo $$ > ${f}; while :; do sleep 0.2; done` });
	await until(() => existsSync(f) && readFileSync(f, "utf8").trim(), "the program runs");
	const pid = Number(readFileSync(f, "utf8"));
	t.after(() => { try { process.kill(pid, "SIGKILL"); } catch {} });
	return { tab, pid };
};

test("a closed tab goes away when its program ignores SIGHUP", async t => {
	const { dir, socket } = await setup(t, "300"), { tab, pid } = await stubborn(t, dir, socket);
	await call(socket, `/api/term/tabs/${tab.id}/close`, "POST");
	await until(async () => !(await call(socket, "/api/term/tabs", "GET")).length, "the tab is gone");
	assert.equal(alive(pid), false, "and so is its program");
});

test("a host that stops takes a program that ignores SIGHUP with it", async t => {
	const { dir, socket, host } = await setup(t, "300"), { pid } = await stubborn(t, dir, socket);
	host.stop();
	await until(() => !alive(pid), "the program is gone");
});

test("a program that ends on SIGHUP gets its time to finish", async t => {
	const { dir, socket } = await setup(t, "10000"), up = join(dir, "up"), done = join(dir, "done");
	const tab = await call(socket, "/api/term/tabs", "POST", { cmd: `trap 'sleep 0.5; touch ${done}; exit' HUP; touch ${up}; while :; do sleep 0.1; done` });
	await until(() => existsSync(up), "the program runs");
	await call(socket, `/api/term/tabs/${tab.id}/close`, "POST");
	await until(async () => !(await call(socket, "/api/term/tabs", "GET")).length, "the tab is gone");
	assert.ok(existsSync(done), "it finished its own cleanup");
});
