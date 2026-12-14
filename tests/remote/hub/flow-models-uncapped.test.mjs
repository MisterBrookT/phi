// @area ui-phone @speed commit
// brook 2026-05 (bug): the hub kept only the first 40 models, dropping every phi-anthropic model, so the phone
// could not pick the default provider. The hub passes on the whole list the Mac sends.
import assert from "node:assert/strict";
import test from "node:test";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

test("the hub keeps every model the Mac sends, including phi-anthropic/claude-opus-5-5 after 60 others", async t => {
	const token = "k".repeat(32), hub = await startRemoteHub({ token, port: 0 });
	t.after(() => hub.close());
	const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, base = `http://127.0.0.1:${hub.port}`;
	const models = [...Array.from({ length: 60 }, (_, i) => ({ id: `other/m${i}`, name: `M${i}` })), { id: "phi-anthropic/claude-opus-5-5", name: "Claude Opus 5.5" }];
	await fetch(`${base}/agent/s1`, { method: "PUT", headers, body: JSON.stringify({ name: "s", cwd: "/tmp", busy: false, model: models[0], thinking: "high", models, thinkingLevels: ["high"], messages: [{ id: "u", role: "user", text: "hi" }] }) });
	const meta = (await (await fetch(`${base}/api/sessions/s1?after=0`, { headers })).json()).meta;
	assert.equal(meta.models.length, 61);
	assert.ok(meta.models.some(m => m.id === "phi-anthropic/claude-opus-5-5"));
});
