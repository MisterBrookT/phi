// @area relay/pins @speed commit
// brook 2026-12-11 (plan): "worker sessions nest under the session that started them in the new page's sidebar."
// Rule: a session's snapshot names the session that started it, and GET /api/sessions passes that `parent` through.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

test("/api/sessions carries the parent a session's snapshot names", async t => {
	const tk = "p".repeat(32), hub = await startRemoteHub({ token: tk, port: 0, transports: [] });
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${tk}`, "content-type": "application/json" };
	const put = (id, extra) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: id, cwd: "/tmp", busy: false, messages: [], ...extra }) });
	await put("lead"); await put("worker", { parent: "lead" }); await put("odd", { parent: { not: "a string" } });
	const list = await (await fetch(`${base}/api/sessions`, { headers })).json();
	const by = Object.fromEntries(list.map(s => [s.id, s]));
	assert.equal(by.worker.parent, "lead");
	assert.equal(by.lead.parent, undefined, "no parent, no field");
	assert.equal(by.odd.parent, undefined, "only an id string passes");
});
