// @area relay/pins @speed commit
// Extensions can use Pi without the remote host. When installed, the host supplies its existing services on the session bus.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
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
