// @area relay/pins @speed commit
// @passes-on-base settings-routes.ts (Density) joins the routers it checks; the base has no such route
// @passes-on-base accounts.ts (Settings > Accounts) joins the routers it checks; the base has no such routes
// @passes-on-base gateway.ts (Settings > Accounts, the gateway card) joins the routers it checks; the base has no such routes
// @passes-on-base groups.ts (the board, phi #303) joins the routers it checks
// @passes-on-base model-roles.ts (the Roles tab) joins the routers it checks; the base has no such routes
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base whole-set guard: main has no gap today; it fails with d70e7b27's parent rule (command dropped from the regex).
// brook 2026-12-10 (invariants report, gap #2): "Relay allow-list: one whole-set test that every hub route (enumerate them
// from the hub's router) is allowed by relayAllowed, or is explicitly Mac-only." d70e7b27: the hub answered
// POST /api/sessions/:id/command but the relay refused it, so the phone said "Phi is older than the phone".
// Routes are read from the router sources (string and regex literals), so a new route must be allowed or listed below.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { sessionRoutes, pageRoutes } from "../../../../plugins/remote/api/session-routes.ts";
import { relayAllowed } from "../../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { registerHubPlugin } from "../../../../plugins/core/hub-plugin.ts";

// Every file that answers hub /api routes, and the export naming the relay rule its plugin registers. A plugin that moved
// out of this repo is skipped (its own repo carries the check).
const ROUTERS = {
	"plugins/remote/hub/remote-hub.ts": undefined,
	"plugins/remote/hub/code-server.ts": "codeRelayAllowed",
	"plugins/remote/mac/mac-controls.ts": "macControlsRelayAllowed",
	"plugins/remote/hub/inspector-routes.ts": "inspectorRelayAllowed",
	"plugins/remote/hub/model-roles.ts": "modelRolesRelayAllowed",
	"plugins/remote/hub/accounts.ts": "accountsRelayAllowed",
	"plugins/remote/hub/gateway.ts": "gatewayRelayAllowed",
	"plugins/remote/hub/groups.ts": "groupsRelayAllowed",
	"plugins/remote/hub/open-quickly.ts": "openQuicklyRelayAllowed",
	"plugins/remote/hub/settings-routes.ts": "settingsRelayAllowed",
	"plugins/foryou/hub.ts": "forYouRelayAllowed",
	"plugins/account/hub.ts": "relay",
};
const root = new URL("../../../../", import.meta.url);
const present = Object.keys(ROUTERS).filter(f => existsSync(new URL(f, root)));
for (const f of present) if (ROUTERS[f]) registerHubPlugin(`test:${f}`, () => ({}), (await import(new URL(f, root).href))[ROUTERS[f]]);
/** Mac-only: the relay must not forward these (the agent itself or local tools use them). */
const MAC_ONLY = new Set([
	"/api/events", // the relay agent streams it itself and forwards events over the socket
	"/api/extras", // read by the relay agent on hello
	"/api/transports", // Mac settings
	"/api/reveal", // Finder / VS Code on the Mac: the phone hides those actions (inspector Info)
	"/api/foryou/intake", // the 4u round writes items on the Mac
	"/api/tmux", // Mac processes ask the hub to own Phi's tmux server (brook 12-18)
]);

const sample = { "[^/]+": "s1", "[a-f0-9]{64}": "a".repeat(64) };
/** Concrete paths for a route regex source: groups expanded (alternatives, optional), wildcards filled in. */
function expand(src) {
	let s = src.replace(/^\^/, "").replace(/\$$/, "").replace(/\\\//g, "/");
	s = s.replace(/\[A-Za-z0-9_-\]\{\d+,\d+\}/g, "x1").replace(/\[a-f0-9\]\{64\}/g, sample["[a-f0-9]{64}"]).replace(/\[\^\/\]\+/g, "s1").replace("[a-zA-Z0-9_-]+", "s1");
	const m = s.match(/\(([^()]*)\)(\?)?/);
	if (!m) return [s];
	const alts = m[1].split("|").concat(m[2] ? [""] : []);
	return alts.flatMap(a => expand(s.slice(0, m.index) + a + s.slice(m.index + m[0].length)));
}
function hubRoutes() {
	const file = "plugins/remote/api/session-routes.ts";
	const out = Object.values(sessionRoutes).map(([method, path]) => ({ file, method, path: "/api/sessions" + path.replace(/:hash/g, "a".repeat(64)).replace(/:(?:id|item)/g, "s1") }));
	for (const [method, path] of Object.values(pageRoutes)) if (method !== "OPTIONS") out.push({ file, method, path: path.replace(/:(?:id|item)/g, "s1") });
	for (const file of present) {
		const src = readFileSync(new URL(file, root), "utf8");
		for (const [, p] of src.matchAll(/"(\/api\/[^"?]*[^/"])"/g)) out.push({ file, path: p });
		for (const [, r] of src.matchAll(/\/(\^\\\/api[^\n]*?\$)\//g)) for (const p of expand(r)) out.push({ file, path: p });
	}
	return out;
}

test("every hub /api route is allowed through the relay or listed Mac-only", () => {
	const routes = hubRoutes();
	assert.ok(routes.length > 40, `found only ${routes.length} routes; did the router move?`);
	assert.ok(routes.some(r => r.path === "/api/sessions/s1/command"));
	const missing = routes.filter(r => !MAC_ONLY.has(r.path) && !(r.method ? relayAllowed(r.path, r.method) : relayAllowed(r.path, "GET") || relayAllowed(r.path, "POST"))).map(r => `${r.file}: ${r.path}`);
	assert.deepEqual([...new Set(missing)], []);
});

test("every Mac-only route is still a hub route (the list does not rot)", () => {
	const paths = new Set(hubRoutes().map(r => r.path));
	for (const p of MAC_ONLY) assert.ok(paths.has(p) || p.startsWith("/api/foryou/"), p);
	for (const p of MAC_ONLY) assert.equal(relayAllowed(p, "GET") || relayAllowed(p, "POST"), false, `${p} is Mac-only but relayAllowed`);
});
