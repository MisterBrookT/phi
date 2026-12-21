// @area tools @speed commit
// Role changes can leave a resumed session missing tools. Restore only named defaults within the applied role.
import "../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { SessionManager, createEventBus } from "@earendil-works/pi-coding-agent";
import registerTool from "../../plugins/core/tool.ts";
import { ROLE_TOOLS_QUERY } from "../../plugins/core/tool-restore.ts";
import { settingsFor } from "../helpers/tool-settings.mjs";
import { kvGet, kvSet, open } from "../../plugins/core/phidb.ts";
import { toolSettings } from "../../plugins/core/tool-settings.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const NAMES = ["vcc_recall", "job", "edit", "write", "contact_supervisor"];
const tool = (name, exposure) => ({ name, description: "d", parameters: { type: "object" }, ...(exposure ? { exposure } : {}), sourceInfo: { source: "builtin", path: `<builtin:${name}>` } });

const harness = ({ all = ["read", "bash", ...NAMES, "history_search"], active = ["read", "bash"], role, roleTools, answeredRole, env = {}, store } = {}) => {
	const sessionManager = SessionManager.inMemory();
	if (role) sessionManager.appendCustomEntry("phi-agent", { role });
	const settings = store ?? settingsFor(sessionManager);
	let activeTools = [...active];
	const commands = new Map();
	const calls = [];
	const appended = [];
	const events = createEventBus();
	// A roles extension answers the query with the role it applied and its allowlist (null = every tool).
	if (roleTools !== undefined) events.on(ROLE_TOOLS_QUERY, query => { query.role = answeredRole ?? role ?? "pi"; query.tools = roleTools; });
	const pi = {
		events,
		getAllTools: () => all.map(name => tool(name, name === "history_search" ? "deferred" : undefined)),
		getActiveTools: () => [...activeTools],
		setActiveTools: names => { calls.push([...names]); activeTools = [...names]; },
		registerCommand: (name, value) => commands.set(name, value),
		on: () => {},
		appendEntry: (...args) => appended.push(args),
	};
	registerTool(pi, settings);
	const notices = [];
	const ctx = { mode: "rpc", sessionManager, ui: { notify: (message, level) => notices.push({ message, level }) } };
	// The runner's own role variables must not leak in: each case sets exactly the ones it means.
	const previous = { ...process.env };
	const SCOPED = ["PHI_AGENT", "PHI_RUN", "PI_SUBAGENT_CHILD"];
	return {
		settings, notices, calls, appended, activeTools: () => activeTools,
		run: async args => {
			for (const key of SCOPED) delete process.env[key];
			Object.assign(process.env, env);
			try { await commands.get("tool").handler(args, ctx); } finally { for (const key of SCOPED) if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
		},
		completions: prefix => commands.get("tool").getArgumentCompletions(prefix),
	};
};

test("restore turns the named defaults on for this session only, adding to the current set", async () => {
	const h = harness();
	await h.run(`restore ${NAMES.join(" ")}`);
	assert.deepEqual(h.activeTools(), ["read", "bash", ...NAMES]);
	assert.equal(h.calls.length, 1);
	assert.deepEqual(h.settings.read(), {}, "shared settings untouched");
	assert.deepEqual(h.appended, [], "no session entry written");
	assert.match(h.notices.at(-1).message, /this session only/);
});

test("restore changes nothing else: a tool the panel would drop stays, a deferred tool stays off", async () => {
	const h = harness({ all: ["read", "bash", "grep", "job", "history_search"], active: ["read", "bash", "grep"] });
	await h.run("restore job");
	assert.deepEqual(h.activeTools(), ["read", "bash", "grep", "job"]);
});

test("a disabled specialist stays off even when named, and unnamed ones are never touched", async () => {
	const h = harness();
	await h.run("restore vcc_recall history_search");
	assert.deepEqual(h.activeTools(), ["read", "bash", "vcc_recall"]);
	assert.match(h.notices.at(-1).message, /history_search \(not on by default\)/);
});

test("user choices win: off and auto stay as chosen", async () => {
	const h = harness();
	h.settings.update({ job: false, edit: "auto" });
	await h.run("restore job edit write");
	assert.deepEqual(h.activeTools(), ["read", "bash", "write"]);
	assert.match(h.notices.at(-1).message, /job \(turned off in \/tool\)/);
	assert.match(h.notices.at(-1).message, /edit \(set to auto in \/tool\)/);
	assert.deepEqual(h.settings.read(), { job: false, edit: "auto" });
});

test("a tool that is not registered is reported, the rest still restore", async () => {
	const h = harness({ all: ["read", "bash", "job"] });
	await h.run("restore job contact_supervisor");
	assert.deepEqual(h.activeTools(), ["read", "bash", "job"]);
	assert.match(h.notices.at(-1).message, /contact_supervisor \(not registered\)/);
});

test("without names it explains itself and changes nothing", async () => {
	const h = harness();
	await h.run("restore");
	assert.equal(h.calls.length, 0);
	assert.equal(h.notices.at(-1).level, "error");
});

test("a role whose limits cannot be read stops before enabling anything", async () => {
	for (const h of [harness({ role: "desk" }), harness({ env: { PHI_RUN: "run:state:token" } }), harness({ env: { PI_SUBAGENT_CHILD: "1" } })]) {
		await h.run("restore job edit");
		assert.equal(h.calls.length, 0);
		assert.deepEqual(h.activeTools(), ["read", "bash"]);
		assert.equal(h.notices.at(-1).level, "error");
		assert.match(h.notices.at(-1).message, /cannot be checked/);
	}
});

test("an answer for a different role than the session's is not trusted", async () => {
	const h = harness({ role: "desk", roleTools: null, answeredRole: "meta" });
	await h.run("restore job");
	assert.equal(h.calls.length, 0);
	assert.match(h.notices.at(-1).message, /cannot be checked/);
});

test("a role's allowlist limits what restore may enable", async () => {
	const h = harness({ role: "worker", roleTools: ["read", "bash", "edit", "job"] });
	await h.run("restore vcc_recall job edit write");
	assert.deepEqual(h.activeTools(), ["read", "bash", "job", "edit"]);
	assert.match(h.notices.at(-1).message, /vcc_recall \(not allowed by role worker\)/);
	assert.match(h.notices.at(-1).message, /write \(not allowed by role worker\)/);
});

test("a role without an allowlist, or plain pi, may restore everything named", async () => {
	for (const h of [harness({ role: "desk", roleTools: null }), harness({ role: "pi" }), harness()]) {
		await h.run("restore job edit");
		assert.deepEqual(h.activeTools(), ["read", "bash", "job", "edit"]);
	}
});

test("invalid answers, unresolved launch roles and a role missing from the branch cannot widen access", async () => {
	for (const h of [
		harness({ role: "desk", roleTools: "job" }),
		harness({ role: "desk", roleTools: [42] }),
		harness({ env: { PHI_AGENT: "unknown" }, roleTools: null }),
		harness({ env: { PI_SUBAGENT_CHILD: "1" }, roleTools: null }),
		harness({ answeredRole: "limited", roleTools: ["read"] }),
	]) {
		await h.run("restore job");
		assert.equal(h.calls.length, 0);
		assert.equal(h.notices.at(-1).level, "error");
	}
});

test("restore cannot write even legacy settings; an ordinary explicit change still saves", async t => {
	const dir = mkdtempSync(join(tmpdir(), "restore-tools-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const legacy = { version: 1, overrides: { write: false, history_search: false } };
	kvSet("tools", legacy, dir);
	const db = open(dir);
	const h = harness({ store: toolSettings(dir) });
	db.exec("PRAGMA query_only=ON");
	await h.run("restore job write");
	assert.deepEqual(h.activeTools(), ["read", "bash", "job"]);
	assert.deepEqual(kvGet("tools", undefined, dir), legacy);
	db.exec("PRAGMA query_only=OFF");
	await h.run("write on");
	assert.equal(h.activeTools().includes("write"), true);
	assert.deepEqual(kvGet("tools", undefined, dir), { write: true, history_search: false });
});

test("restore is offered in completions", () => {
	assert.ok(harness().completions("res")?.some(item => item.value === "restore"));
});
