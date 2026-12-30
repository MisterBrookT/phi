// @area relay/pins @speed commit
// 2026-12-25 (phi and pi-x separate): without pi-x the new page listed no Pi session, because only pi-x wrote the session events
// the terminal host reads. Rules: phi writes them itself, in the format they always had; the state plugin of an older add-on asks
// phi for its write function at every event and gets one that does nothing, so each event is written once in either load order,
// also over a /reload. Only a real quit writes `ended`; a failing log never reaches the session.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { userAgent } from "../../../plugins/core/phi-home.ts";
import { claimStart } from "../../../plugins/core/start-claim.ts";
import { registerServices } from "../../../plugins/remote/session/services.ts";
import { registerSessionEvents } from "../../../plugins/remote/session/session-events.ts";
import { emit, read, sessions } from "../../../state/index.ts";

const dir = mkdtempSync(join(tmpdir(), "session-events-")), addon = join(dir, "addon");
process.env.STATE_EVENTS = join(dir, "events");
test.after(() => rmSync(dir, { recursive: true, force: true }));
// The host part an add-on ships for its own writer: it would hand out the real emit.
mkdirSync(join(addon, "plugins/state"), { recursive: true });
globalThis.__realEmit = emit;
writeFileSync(join(addon, "plugins/state/host.ts"), "export const host = () => ({ emit: globalThis.__realEmit, commandLabel: () => 'add-on' });\n");

const phi = pi => { registerServices(pi, [addon]); registerSessionEvents(pi); };
/** The add-on's writer: asks `phi:host:state` at every write. */
const older = pi => {
	let id; const put = event => { const bag = {}; pi.events.emit("phi:host:state", bag); if (id) bag.emit?.("session", id, event, { fields: { from: "add-on" } }); };
	pi.on("session_start", (_e, ctx) => { id = ctx.sessionManager.getSessionId(); put("started"); });
	pi.on("agent_start", () => put("busy")); pi.on("agent_end", () => put("idle"));
	pi.on("session_shutdown", e => put(e.reason === "reload" ? "reload" : "ended"));
};
/** One Pi process: load(...) is a start or a /reload with these extensions, on a fresh bus as Pi gives it. */
function rig(id, file) {
	let h = {};
	const ctx = { cwd: "/w/phi", model: { id: "m1", provider: "p1" }, sessionManager: { getSessionId: () => id, getSessionFile: () => file, getSessionName: () => "phi" } };
	const fire = (name, e = {}) => { for (const f of h[name] ?? []) f({ type: name, ...e }, ctx); };
	return { ctx, fire, events: () => read("session", id), names: () => read("session", id).map(e => e.event),
		load(...list) { h = {}; const pi = { events: new EventEmitter(), on: (n, f) => { (h[n] ??= []).push(f); } }; for (const f of list) f(pi); return pi; } };
}
const env = (t, name, value) => { const old = process.env[name]; if (value === undefined) delete process.env[name]; else process.env[name] = value; t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old; }); };

test("phi alone: every session event once, with the fields the log always had", t => {
	env(t, "PI_SESSION_ID", undefined); env(t, "PHI_RESTARTING", undefined);
	const s = rig("alone"); s.load(phi);
	s.fire("session_start", { reason: "startup" }); s.fire("agent_start");
	s.fire("tool_execution_start", { toolCallId: "t1", args: { command: "npm test" } }); s.fire("tool_execution_end", { toolCallId: "t1", toolName: "bash", durationMs: 12.4 });
	s.fire("model_select", { model: { id: "auto", provider: "p2" } });
	for (let i = 0; i < 2; i++) s.fire("turn_end", { message: { role: "assistant", model: "m2", provider: "p2" } });
	s.fire("agent_end"); s.fire("session_shutdown", { reason: "quit" });
	assert.deepEqual(s.names(), ["started", "busy", "tool", "model", "model", "idle", "ended"]);
	const [started, , tool, picked, answered] = s.events();
	assert.deepEqual([started.name, started.cwd, started.pid, started.model, started.provider, started.reason, started.source], ["phi", "/w/phi", process.pid, "m1", "p1", "startup", "phi"]);
	assert.equal("parent" in started, false);
	assert.deepEqual([tool.tool, tool.ms, tool.ok, typeof tool.label], ["bash", 12, true, "string"]);
	assert.deepEqual([picked.model, picked.selected, answered.model, answered.answered], ["auto", true, "m2", true], "an alias, then the model that answered, once");
	assert.equal(sessions().alone.status, "ended");
});

for (const [order, list] of [["phi first", [phi, older]], ["the add-on first", [older, phi]]]) test(`with an older add-on, ${order}: nothing twice, nothing missing, also over /reload`, t => {
	env(t, "PHI_RESTARTING", undefined);
	const id = order.replace(/ /g, "-"), s = rig(id), once = () => { s.fire("session_start", { reason: "startup" }); s.fire("agent_start"); s.fire("agent_end"); };
	s.load(...list); once(); s.fire("session_shutdown", { reason: "reload" });
	s.load(...[...list].reverse()); once(); s.fire("session_shutdown", { reason: "quit" });
	assert.deepEqual(s.names(), ["started", "busy", "idle", "reload", "started", "busy", "idle", "ended"]);
	assert.equal(s.events().some(e => e.from === "add-on"), false);
});

// 12-28: `ended` says how. Pi reports a key, /quit and a signal all as "quit"; a session that makes room for another says so.
test("ended says how: ctrl+d, ctrl+c, quit, or the session that took its place", t => {
	env(t, "PHI_RESTARTING", undefined);
	const how = (name, keys, reason = "quit") => {
		const s = rig(name); let press; Object.assign(s.ctx, { mode: "tui", ui: { onTerminalInput: f => { press = f; } } });
		s.load(phi); s.fire("session_start"); for (const k of keys) assert.equal(press(k), undefined, "the key goes on to Pi"); s.fire("session_shutdown", { reason });
		return s.events().at(-1).how;
	};
	assert.equal(how("k1", ["\x04"]), "ctrl+d"); assert.equal(how("k2", ["\x1b[100;5u", "\x1b[100;5:3u"]), "ctrl+d", "a terminal with the kitty keys, and the key let go");
	assert.equal(how("k3", ["\x03", "\x03"]), "ctrl+c"); assert.equal(how("k4", ["\x04", "/quit", "\r"]), "quit"); assert.equal(how("k5", []), "quit");
	assert.equal(how("k6", ["\x04"], "new"), "new");
});

test("a session started on an older phi reloads onto this one: the add-on writes until the reload, phi after it", t => {
	env(t, "PHI_RESTARTING", undefined);
	const s = rig("mixed"), oldPhi = pi => pi.events.on("phi:host:state", bag => Object.assign(bag, { emit }));
	s.load(oldPhi, older); s.fire("session_start"); s.fire("session_shutdown", { reason: "reload" });
	s.load(phi, older); s.fire("session_start"); s.fire("session_shutdown", { reason: "quit" });
	assert.deepEqual(s.events().map(e => [e.event, e.from ?? "phi"]), [["started", "add-on"], ["reload", "add-on"], ["started", "phi"], ["ended", "phi"]]);
});

test("a reload or a restart never ends the session, and a cut-off turn does not stay busy", t => {
	for (const [id, reason, restarting] of [["reload", "reload"], ["restart", "quit", "1"]]) {
		env(t, "PHI_RESTARTING", restarting);
		const s = rig(id); s.load(phi); s.fire("session_start"); s.fire("agent_start"); s.fire("session_shutdown", { reason });
		assert.deepEqual(s.names(), ["started", "busy", "idle", "reload"]); assert.equal(s.events().at(-1).midTurn, true);
	}
});

test("started names the parent: a helper's file path first, else PI_SESSION_ID, never its own id", t => {
	env(t, "PHI_RESTARTING", undefined);
	const started = (id, file, parent) => { env(t, "PI_SESSION_ID", parent); const s = rig(id, file); s.load(phi); s.fire("session_start"); return s.events()[0]; };
	assert.equal(started("w1", "/s/x_w1.jsonl", "lead").parent, "lead");
	assert.equal(started("w2", "/s/x_w2.jsonl", "w2").parent, undefined);
	const h = started("w3", "/s/--w--/2026-12-06T12-33-57-575Z_lead-2/be685260-8250-439d-8a8f-03fd5366ea55/run-1/session.jsonl", "other");
	assert.deepEqual([h.parent, h.run, h.child], ["lead-2", "be685260-8250-439d-8a8f-03fd5366ea55", 1]);
});

test("a session whose name or file cannot be read still starts, and its later events are written", () => {
	const s = rig("unnamed"); s.ctx.sessionManager.getSessionName = () => { throw new Error("no name"); }; s.load(phi);
	assert.doesNotThrow(() => s.fire("session_start")); s.fire("agent_start");
	assert.deepEqual(s.names(), ["busy"]);
});

test("a log that cannot be written never throws into the session", t => {
	writeFileSync(join(dir, "file"), ""); env(t, "STATE_EVENTS", join(dir, "file"));
	const s = rig("broken"); s.load(phi);
	assert.doesNotThrow(() => { s.fire("session_start"); s.fire("agent_start"); s.fire("session_shutdown", { reason: "quit" }); });
});

// Last in the file: a noted signal stays noted for the life of the process.
test("ended says which signal ended Pi, also when a key came just before", t => {
	env(t, "PHI_RESTARTING", undefined);
	const stay = () => {}, s = rig("sig"); let press; Object.assign(s.ctx, { mode: "tui", ui: { onTerminalInput: f => { press = f; } } });
	s.load(phi); s.fire("session_start"); press("\x04");
	process.on("SIGHUP", stay); // Pi's own handler: without one the signal would end this process
	try { process.emit("SIGHUP", "SIGHUP"); } finally { process.off("SIGHUP", stay); }
	s.fire("session_shutdown", { reason: "quit" });
	assert.equal(s.events().at(-1).how, "SIGHUP");
});

test("a session that ended may be started again at once; a /reload, a restart in place or a claim of the next starter is kept", t => {
	for (const [id, reason, restarting, free, before] of [["quits", "quit", undefined, true, true], ["forks", "fork", undefined, true, true], ["reloads", "reload", undefined, false, true], ["restarts", "quit", "1", false, true], ["next", "quit", undefined, false, false]]) {
		env(t, "PHI_RESTARTING", restarting); assert.equal(claimStart(id), true);
		if (before) { const at = Date.now() / 1000 - process.uptime() - 1; utimesSync(join(userAgent(), "run", `start-${id}`), at, at); } // the starter made it before this process
		const s = rig(id); s.load(phi); s.fire("session_start", { reason: "startup" }); assert.equal(claimStart(id), false, "running keeps it");
		s.fire("session_shutdown", { reason }); assert.equal(claimStart(id), free, id);
	}
});
