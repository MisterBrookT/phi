// @area relay/pins @speed pr
// @passes-on-base phi 2026-12-27: only drops the terminal host's session list, deleted with /v2/ (#400); the events are unchanged
// 2026-12-25: without pi-x no session wrote its events. Rule: a real Pi with phi alone and remote off writes that it started,
// is busy during a turn, idle after it, and ended when it quits.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";

const dir = mkdtempSync(join(tmpdir(), "listed-"));
Object.assign(process.env, { STATE_EVENTS: join(dir, "events"), PHI_PACKAGES: "" });
const { startRecordedPi, until } = await import("../../helpers/tui-recorder.mjs"), { read } = await import("../../../state/index.ts");
test.after(() => rmSync(dir, { recursive: true, force: true }));

test("a real Pi without pi-x and with remote off writes its own events until it quits", async () => {
	const pi = await startRecordedPi({ tools: null, env: { PHI_REMOTE_AUTOSTART: "0" } });
	let id;
	try {
		pi.runtime.session.agent.state.model = pi.faux.getModel();
		id = pi.runtime.session.sessionManager.getSessionId();
		const first = read("session", id).find(e => e.event === "started");
		assert.deepEqual([first?.pid, typeof first?.cwd], [process.pid, "string"]);
		pi.faux.setResponses([fauxAssistantMessage("pong")]);
		await pi.runtime.session.prompt("ping");
		await until(() => read("session", id).some(e => e.event === "idle"), 10_000, "the end of the turn");
		assert.deepEqual(read("session", id).map(e => e.event).filter(e => e !== "model"), ["started", "busy", "idle"]);
	} finally { await pi.stop(); }
	const end = read("session", id).at(-1); assert.deepEqual([end.event, end.how], ["ended", "quit"]);
});
