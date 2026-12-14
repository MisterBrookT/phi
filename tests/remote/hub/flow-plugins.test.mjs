// @area relay/pins @speed commit
// @passes-on-base only removed the import-boundary test (now tests/flow-depcruise.test.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { relayAllowed } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { registerHubPlugin } from "../../../plugins/core/hub-plugin.ts";

const auth = { authorization: `Bearer ${"t".repeat(32)}` };

test("a plugin adds its own routes, phone events and session fields to the hub", async t => {
	const seen = [];
	const plugin = hub => ({
		initial: () => [["demo", { n: 1 }]],
		summary: id => id === "s1" ? { demo: true } : undefined,
		sessionJoined: id => seen.push(id),
		route: (method, path) => method === "GET" && path === "/api/demo" ? { status: 200, body: { live: hub.liveSessions().map(s => s.id) } } : undefined,
	});
	const hub = await startRemoteHub({ token: "t".repeat(32), port: 0, plugins: [plugin] });
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, messages: [] }) });
	assert.deepEqual(await (await fetch(`${base}/api/demo`, { headers: auth })).json(), { live: ["s1"] });
	assert.deepEqual(await (await fetch(`${base}/api/extras`, { headers: auth })).json(), [["demo", { n: 1 }]]);
	assert.equal((await (await fetch(`${base}/api/sessions`, { headers: auth })).json())[0].demo, true);
	assert.deepEqual(seen, ["s1"]);
	assert.equal((await fetch(`${base}/api/foryou`, { headers: auth })).status, 404, "without the 4u plugin the hub has no 4u");
});

test("the relay forwards a plugin's routes only once that plugin registered", () => {
	assert.ok(!relayAllowed("/api/plugin-x", "GET"));
	registerHubPlugin("plugin-x", () => ({}), (path, method) => method === "GET" && path === "/api/plugin-x");
	assert.ok(relayAllowed("/api/plugin-x", "GET"));
	assert.ok(!relayAllowed("/api/plugin-x", "POST"));
});
