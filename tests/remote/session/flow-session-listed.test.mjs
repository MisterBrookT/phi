// @area relay/pins @speed pr
// 2026-12-25: without pi-x the new page's sidebar listed no Pi session. Rule: a real Pi with phi alone and remote off is in the
// terminal host's session list, busy only during a turn, and leaves it when it quits.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";

const dir = mkdtempSync(join(tmpdir(), "listed-"));
Object.assign(process.env, { STATE_EVENTS: join(dir, "events"), PHI_TERM_SESSIONS_MS: "0", PHI_PACKAGES: "" });
const { startHost } = await import("../../helpers/term-host.mjs"), { startRecordedPi, until } = await import("../../helpers/tui-recorder.mjs"), { read } = await import("../../../state/index.ts");
const socket = join(dir, "term.sock"), host = await startHost(socket);
test.after(async () => { await host.stop(); rmSync(dir, { recursive: true, force: true }); });
const listed = () => new Promise((ok, bad) => request({ socketPath: socket, path: "/meta" }, res => { let b = ""; res.on("data", d => { b += d; }); res.on("end", () => ok(JSON.parse(b).sessions)); }).on("error", bad).end());

test("a real Pi without pi-x and with remote off is listed until it quits", async () => {
	const pi = await startRecordedPi({ tools: null, env: { PHI_REMOTE_AUTOSTART: "0" } });
	let id;
	try {
		pi.runtime.session.agent.state.model = pi.faux.getModel();
		id = pi.runtime.session.sessionManager.getSessionId();
		await until(async () => (await listed()).some(s => s.id === id), 10_000, "the session in the list");
		const row = (await listed()).find(s => s.id === id);
		assert.deepEqual([row.pid, row.busy, typeof row.cwd], [process.pid, false, "string"]);
		pi.faux.setResponses([fauxAssistantMessage("pong")]);
		await pi.runtime.session.prompt("ping");
		await until(() => read("session", id).some(e => e.event === "idle"), 10_000, "the end of the turn");
		assert.deepEqual(read("session", id).map(e => e.event).filter(e => e !== "model"), ["started", "busy", "idle"]);
	} finally { await pi.stop(); }
	await until(async () => !(await listed()).some(s => s.id === id), 10_000, "the session gone from the list");
	assert.equal(read("session", id).at(-1).event, "ended");
});
