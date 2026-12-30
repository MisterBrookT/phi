// @area tools @speed commit
// tools 2026-12-28: Settings shows the Mac's model gateway: "only authenticated authorized settings access ... no secrets ... finish
// status". brook 12-28: a working on/off switch with an in-use guard. A fake svkit and a fake gateway; no test touches the real ones.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gatewayHub, gatewayRelayAllowed } from "../../../plugins/remote/hub/gateway.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { relayAllowed } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { fakeSvkit, OFF, ON } from "../../helpers/fake-svkit.mjs";
import { registerHubPlugin } from "../../../plugins/core/hub-plugin.ts";

const TOKEN = "t".repeat(43), KEY = "client-key-secret";
/** svkit's state as it writes it, and a gateway that answers as `gw` says ({health, models, hang, text}). */
async function mac(t, { services = { cliproxy: { pid: 7 } }, age = 1, gw = {}, pi, says = { status: ON }, mackit } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "gateway-")), stateFile = join(dir, "state.json"), keyFile = join(dir, "client-key"), modelsFile = join(dir, "models.json"), asked = [];
	writeFileSync(stateFile, JSON.stringify({ heartbeat: Date.now() / 1000 - age, services })); writeFileSync(keyFile, `${KEY}\n`);
	const server = createServer((req, res) => {
		asked.push({ line: `${req.method} ${req.url}`, key: req.headers.authorization === `Bearer ${KEY}` });
		if (gw.hang) return;
		if (req.url === "/healthz") { res.writeHead(gw.health ?? 200); return res.end("{}"); }
		res.writeHead(gw.models ?? 200, { "content-type": "application/json" }); res.end(gw.text ?? JSON.stringify({ data: [{ id: "a" }, { id: "b" }] }));
	});
	await new Promise(r => server.listen(0, "127.0.0.1", r));
	t.after(() => { server.closeAllConnections(); server.close(); });
	const origin = `http://127.0.0.1:${server.address().port}`;
	if (pi) writeFileSync(modelsFile, JSON.stringify({ providers: pi(origin) }));
	const svkit = fakeSvkit(dir, says), other = mackit && fakeSvkit(mkdtempSync(join(tmpdir(), "mackit-")), mackit);
	const hub = await startRemoteHub({ port: 0, token: TOKEN, plugins: [gatewayHub({ stateFile, keyFile, modelsFile, origin, waitMs: 300, freshMs: 0, svkit: svkit.cmd, mackit: other?.cmd ?? [join(dir, "no-mackit")] })] });
	t.after(() => hub.close());
	const ask = async (method = "GET", path = "/api/gateway", token = TOKEN, body) => { const r = await fetch(`http://127.0.0.1:${hub.port}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json().catch(() => undefined) }; };
	return { ask, asked, svkit, mackit: other, origin, server, stateFile, keyFile };
}

test("without the hub's sign-in nothing is asked and nothing is told", async t => {
	const { ask, asked } = await mac(t);
	for (const token of [null, "wrong", "x".repeat(43)]) assert.deepEqual(await ask("GET", "/api/gateway", token), { status: 401, body: { error: "unauthorized" } });
	assert.deepEqual(asked, []);
});

test("a running gateway: on, the number of models it lists; two free reads and no key in the answer", async t => {
	const { ask, asked, origin } = await mac(t), r = await ask();
	assert.deepEqual(r, { status: 200, body: { state: "on", url: `${origin}/v1`, switch: { on: true, can: true, busy: false, why: null }, parts: [], configured: { key: true, pi: null }, verified: { at: r.body.verified.at, ready: true, models: { state: "ok", count: 2 } } } });
	assert.ok(Math.abs(Date.now() - r.body.verified.at) < 5_000);
	assert.deepEqual(asked, [{ line: "GET /healthz", key: false }, { line: "GET /v1/models", key: true }]);
	assert.doesNotMatch(JSON.stringify(r), new RegExp(KEY));
});

test("not healthy, hanging, gone and unknown are each said, never 'on'", async t => {
	const none = { state: "unknown", count: null }, state = async o => { const { body } = await (await mac(t, o)).ask(); return [body.state, body.verified.ready, body.verified.models]; };
	assert.deepEqual(await state({ gw: { health: 500 } }), ["degraded", false, none]);
	assert.deepEqual(await state({ gw: { hang: true } }), ["degraded", false, none]);
	assert.deepEqual(await state({ gw: { health: 500 }, services: { cliproxy: { pid: null } } }), ["off", false, none]);
	assert.deepEqual(await state({ gw: { health: 500 }, age: 120 }), ["unknown", false, none], "svkit itself is not running: its state is old");
});

test("what svkit runs with it is told as svkit says it", async t => {
	const parts = [{ name: "copy", wanted: "on", state: "on", reason: null }, { name: "tunnel", wanted: "on", state: "failing", reason: "exit 255" }];
	const { body } = await (await mac(t, { says: { status: { ...ON, parts } } })).ask();
	assert.deepEqual(body.parts, [{ name: "copy", state: "on", reason: null }, { name: "tunnel", state: "failing", reason: "exit 255" }]);
});

test("a model list that cannot be read is an error without the gateway's own words", async t => {
	for (const gw of [{ models: 401, text: `{"error":"bad key ${KEY}"}` }, { text: "<html>" }, { text: "null" }, { text: '{"data":"x"}' }]) {
		const { body } = await (await mac(t, { gw })).ask();
		assert.deepEqual([body.state, body.verified.models], ["on", { state: "error", count: null }]); assert.doesNotMatch(JSON.stringify(body), /bad key|html/);
	}
});

test("configured is what the files say: the key and whether Pi's models.json points here; no key or address of a provider is told", async t => {
	const pi = async providers => { const { body } = await (await mac(t, { pi: providers })).ask(); assert.doesNotMatch(JSON.stringify(body), /pi-secret|example/); return body.configured.pi; };
	assert.equal(await pi(origin => ({ a: { baseUrl: "https://example.com/v1" }, b: { baseUrl: `${origin}/v1`, apiKey: "pi-secret" } })), true);
	assert.equal(await pi(() => ({ a: { baseUrl: "https://example.com/v1", apiKey: "pi-secret" }, b: null, c: {} })), false);
	const m = await mac(t, { services: { cliproxy: { pid: 7 } } }); writeFileSync(m.keyFile, "");
	const { body } = await m.ask(); assert.deepEqual(body.configured, { key: false, pi: null });
});

test("no gateway on this Mac, or no svkit: 404, so the page shows no card", async t => {
	const a = await mac(t, { services: { other: { pid: 1 } } }); assert.equal((await a.ask()).status, 404); assert.deepEqual(a.asked, []);
	const b = await mac(t); writeFileSync(b.stateFile, "{ half"); assert.equal((await b.ask()).status, 404);
});

/** The answer after the switch has ended. */
async function ended(ask) { for (;;) { const { body } = await ask(); if (!body.switch.busy) return body; } }

test("off and on are svkit's: one fixed command, the choice shown at once, then what came of it", async t => {
	const { ask, svkit } = await mac(t, { says: { status: ON, turn: OFF, ms: 400 } });
	assert.deepEqual(await ask("POST", "/api/gateway", TOKEN, { on: false }), { status: 202, body: {} });
	assert.deepEqual((await ask()).body.switch, { on: false, can: false, busy: true, why: null });
	assert.equal((await ask("POST", "/api/gateway", TOKEN, { on: true })).status, 409, "a second device waits its turn");
	svkit.say({ status: OFF, turn: ON });
	assert.deepEqual((await ended(ask)).switch, { on: false, can: true, busy: false, why: null });
	assert.equal((await ask("POST", "/api/gateway", TOKEN, { on: true })).status, 202); await ended(ask);
	assert.deepEqual(svkit.asked(), ["off cliproxy --json", "on cliproxy --json"]);
});

test("in use, or nobody can tell: it stays on and the reason is said", async t => {
	const why = "last request 3 min ago; it counts as unused after 15 min";
	const { ask } = await mac(t, { says: { status: ON, turn: { ...ON, error: { code: "busy", message: why } } } });
	await ask("POST", "/api/gateway", TOKEN, { on: false });
	assert.deepEqual((await ended(ask)).switch, { on: true, can: true, busy: false, why: `Still on: ${why}.` });
});

test("an svkit without on and off, one that says it cannot, and one that dies: no switch, or a plain word, never a false off", async t => {
	const old = await mac(t, { says: { status: "SERVICE  STATE\ncliproxy ok" } });
	assert.deepEqual((await old.ask()).body.switch, { on: true, can: false, busy: false, why: "The svkit on this Mac cannot turn it on or off yet." });
	const restart = "the running svkit is older than on/off; it needs one restart", m = await mac(t, { says: { status: { ...ON, canSwitch: false, reason: restart }, turn: "Traceback" } });
	assert.deepEqual((await m.ask()).body.switch, { on: true, can: false, busy: false, why: restart });
	await m.ask("POST", "/api/gateway", TOKEN, { on: false });
	const after = await ended(m.ask); assert.equal(after.switch.on, true); assert.match(after.switch.why, /gave no answer/);
	assert.equal((await (await mac(t, { says: { status: { ...ON, state: "starting" } } })).ask()).body.state, "starting");
});

test("only true or false is taken, only with the hub's sign-in, and only these two routes pass the phone's relay", async t => {
	const { ask, svkit } = await mac(t);
	for (const on of ["off", null, 0, undefined, "; rm -rf /"]) assert.equal((await ask("POST", "/api/gateway", TOKEN, { on })).status, 400);
	assert.equal((await ask("POST", "/api/gateway", "x".repeat(43), { on: false })).status, 401);
	registerHubPlugin("relay:gateway-test", () => ({}), gatewayRelayAllowed);
	for (const m of ["GET", "POST"]) assert.equal(relayAllowed("/api/gateway", m), true);
	for (const [m, p] of [["DELETE", "/api/gateway"], ["POST", "/api/gateway/off"], ["GET", "/api/gateway/"], ["GET", "/api/gateway/x"]]) {
		assert.equal((await ask(m, p)).status, 404, `${m} ${p}`); assert.equal(relayAllowed(p, m), false, `${m} ${p}`);
	}
	assert.deepEqual(svkit.asked(), []);
});

// mackit 2026-12-30 (brook: the gateway moves from svkit to mackit): the page follows by itself, and never talks to both.
test("mackit has the gateway: it is asked and switched there, also with no svkit left on this Mac", async t => {
	const m = await mac(t, { services: {}, mackit: { status: ON, turn: OFF } });
	assert.equal((await m.ask()).body.state, "on");
	assert.equal((await m.ask("POST", "/api/gateway", TOKEN, { on: false })).status, 202); await ended(m.ask);
	assert.deepEqual([m.mackit.asked(), m.svkit.asked()], [["off cliproxy --json"], []]);
});
test("mackit does not know the gateway yet: svkit is asked and switched, as before", async t => {
	const unknown = { version: 1, name: "cliproxy", error: { code: "unknown_service", message: "no such service" } };
	const m = await mac(t, { mackit: { status: unknown, turn: unknown }, says: { status: ON, turn: OFF } });
	assert.deepEqual((await m.ask()).body.switch, { on: true, can: true, busy: false, why: null });
	await m.ask("POST", "/api/gateway", TOKEN, { on: false }); await ended(m.ask);
	assert.deepEqual([m.mackit.asked(), m.svkit.asked()], [[], ["off cliproxy --json"]]);
	assert.equal((await (await mac(t, { services: {}, mackit: { status: unknown } })).ask()).status, 404);
});
test("a mackit that gives no answer: said so, and svkit is not switched in its place", async t => {
	const m = await mac(t, { gw: { health: 500 }, mackit: { status: "Traceback", turn: "Traceback" } }), { body } = await m.ask();
	assert.deepEqual([body.state, body.switch.can, body.switch.why], ["unknown", false, "mackit gives no answer."]);
	await m.ask("POST", "/api/gateway", TOKEN, { on: true }); await ended(m.ask); assert.deepEqual(m.svkit.asked(), []);
});
