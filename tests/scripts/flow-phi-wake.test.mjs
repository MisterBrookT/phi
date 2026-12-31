// @area tools @speed commit
// pix 2027-01-01: a sleeping session is woken from outside any session, without pix knowing the server's address or token.
// `phi.mjs wake <session id>` exits
// - 0 when the server took it: that id was asked for once, with the token;
// - 3 only when no server is running: nothing was started, the caller may start it itself;
// - 1 with one line on stderr when it was refused, or when the answer never came (the session may be starting);
// - 2 when the id is missing or not one.
import "../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import test from "node:test";
import { remoteTokenPath } from "../../plugins/core/hub-paths.ts";

const token = "w".repeat(32), cli = new URL("../../scripts/phi.mjs", import.meta.url).pathname;
mkdirSync(dirname(remoteTokenPath), { recursive: true }); writeFileSync(remoteTokenPath, `${token}\n`);
const wake = (port, ...args) => new Promise(ok => {
	const p = spawn(process.execPath, [cli, "wake", ...args], { env: { ...process.env, PHI_REMOTE_PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] }); let out = "", err = "";
	p.stdout.on("data", d => { out += d; }); p.stderr.on("data", d => { err += d; }); p.on("close", code => ok({ code, out, err }));
});
/** A server that answers with `answer(res)` and keeps what it was asked. */
async function server(t, answer) {
	const asked = [], s = createServer((req, res) => { let b = ""; req.on("data", d => { b += d; }); req.on("end", () => { asked.push([req.method, req.url, req.headers.authorization, b]); answer(res, req); }); });
	await new Promise(r => s.listen(0, "127.0.0.1", r)); t.after(() => { s.closeAllConnections(); s.close(); });
	return { asked, port: s.address().port };
}

test("taken: exit 0, asked once with the token", async t => {
	const { asked, port } = await server(t, res => { res.writeHead(202, { "content-type": "application/json" }); res.end('{"started":true}'); });
	assert.deepEqual(await wake(port, "01a2-b"), { code: 0, out: "", err: "" });
	assert.deepEqual(asked, [["POST", "/api/resume", `Bearer ${token}`, '{"id":"01a2-b"}']]);
});
test("no server: exit 3", async t => {
	const { port } = await server(t, () => {}), gone = createServer(); await new Promise(r => gone.listen(0, "127.0.0.1", r));
	const free = gone.address().port; await new Promise(r => gone.close(r)); assert.notEqual(free, port);
	const r = await wake(free, "a"); assert.equal(r.code, 3); assert.match(r.err, /^phi wake: .*not running\n$/);
});
test("refused: exit 1 with the server's reason", async t => {
	const { port } = await server(t, res => { res.writeHead(409, { "content-type": "application/json" }); res.end('{"error":"it is open in another terminal"}'); });
	assert.deepEqual(await wake(port, "a"), { code: 1, out: "", err: "phi wake: it is open in another terminal\n" });
});
test("the answer never came: exit 1, not 3", async t => {
	const { port, asked } = await server(t, (_, req) => req.socket.destroy());
	const r = await wake(port, "a"); assert.equal(r.code, 1); assert.equal(asked.length, 1); assert.match(r.err, /^phi wake: .*may be starting.*\n$/); assert.equal(r.err.split("\n").length, 2);
});
test("no id, or not one: exit 2, nothing asked", async t => {
	const { port, asked } = await server(t, res => res.end());
	for (const a of [[], ["../x"], ["a", "b"]]) assert.equal((await wake(port, ...a)).code, 2);
	assert.equal(asked.length, 0);
});
