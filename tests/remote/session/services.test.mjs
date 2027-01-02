// @area relay/pins @speed commit
// Extensions can use Pi without the remote host. When installed, the host supplies its existing services on the session bus.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { reportCallbackError } from "../../../plugins/core/stale.ts";
import { readConfig } from "../../../plugins/core/config.ts";
import { phiHome } from "../../../plugins/core/phi-home.ts";
import { takeTurnResume, TURN_RESUME_TEXT } from "../../../plugins/core/turn-resume.ts";
import { runReload } from "../../../plugins/remote/session/remote-autoreload.ts";
import { registerServices } from "../../../plugins/remote/session/services.ts";

function session() {
	const events = new EventEmitter(), lifecycle = new EventEmitter(), sent = [];
	const pi = { events, on: lifecycle.on.bind(lifecycle), sendMessage: (...args) => sent.push(args) };
	const start = id => lifecycle.emit("session_start", { reason: "reload" }, { sessionManager: { getSessionId: () => id } });
	return { pi, sent, start };
}

test("the query returns the host implementations synchronously and only on the registered Pi bus", () => {
	const host = session(), other = session();
	registerServices(host.pi);
	const bag = {}, absent = {};
	host.pi.events.emit("phi:services:query", bag);
	other.pi.events.emit("phi:services:query", absent);
	assert.deepEqual(absent, {});
	for (const key of ["brookOnline", "configDefaults", "installedConfig", "AUTO_KEY"]) assert.ok(!(key in bag), `${key}: the add-on has its own`);
	for (const key of ["talkSend", "talkSender"]) assert.ok(!(key in bag), `${key}: the /talk queue is the add-on's (tests/core/flow-talk-hold.test.mjs)`);
	assert.deepEqual([bag.reportCallbackError, bag.readConfig, bag.phiHome], [reportCallbackError, readConfig, phiHome]);
	for (const key of ["injector", "injectionMessage", "registerMessageRenderer", "nativeComponent", "nativeLine", "isOrderedWidget", "setOrderedWidget", "setScreenPart", "withSpecialistExposure", "singleInterval", "stopSingle", "nativeCallText", "computerVerbs"]) {
		assert.equal(typeof bag[key], "function", key);
	}
	assert.deepEqual(bag.injectionMessage("check", { kind: "check", summary: "waiting", text: "check now" }).details.inject, { kind: "check", summary: "waiting" });
});

test("a plugin host adapter is lazy, per session, and not rediscovered through linked folders", t => {
	const root = mkdtempSync(join(tmpdir(), "host-part-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const dir = join(root, "plugins", "notes");
	mkdirSync(dir, { recursive: true });
	symlinkSync(dir, join(root, "plugins", "linked"), "dir");
	writeFileSync(join(dir, "host.ts"), `export function host(pi) { pi.events.emit("made", {}); return { events: pi.events, identity: {} }; }`);
	const a = session(), b = session();
	let made = 0;
	a.pi.events.on("made", () => made++);
	for (const { pi } of [a, b]) registerServices(pi, [root]);
	assert.equal(made, 0);
	const query = (pi, name) => { const bag = {}; pi.events.emit(`phi:host:${name}`, bag); return bag; };
	assert.deepEqual(query(a.pi, "linked"), {});
	assert.deepEqual(query(a.pi, "missing"), {});
	const first = query(a.pi, "notes");
	assert.equal(first.events, a.pi.events);
	assert.equal(query(a.pi, "notes").identity, first.identity);
	assert.notEqual(query(b.pi, "notes").identity, first.identity);
	assert.equal(made, 1);
});

test("a busy reload resumes once in the right session even without any job extension", async () => {
	const { pi, sent, start } = session();
	const id = "interrupted";
	await runReload({
		isIdle: () => false, abort() {}, async waitForIdle() {}, ui: {}, sessionManager: { getSessionId: () => id },
		async reload() { registerServices(pi); start("unrelated"); assert.deepEqual(sent, []); start(id); },
	}, true);
	assert.equal(takeTurnResume(id), false, "an older job extension cannot resume the same turn again");
	start(id);
	assert.deepEqual(sent, [[{ customType: "phi-reload-resume", content: TURN_RESUME_TEXT, display: true }, { triggerTurn: true, deliverAs: "followUp" }]]);
});
