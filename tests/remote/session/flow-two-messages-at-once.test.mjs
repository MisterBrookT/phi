// @area chat @speed pr
// tools 2027-01-02: two messages that reach an idle session in one answer were both confirmed, but Pi refused the second ("already
// processing"), so it was lost without a word. Rule: every message handed out is in the chat once, whoever sent it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import registerRemote from "../../../plugins/remote/index.ts";
import { piSession, say } from "../../helpers/pi-session.mjs";
import { sessionHub } from "../../helpers/session-hub.mjs";
import { tempDir } from "../../helpers/temp-dir.mjs";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const ORDER = ["first", "second", "third, an alert"];
// "followUp" means after the work in progress, so it comes behind a message that joins that work.
for (const [name, second, order = ORDER] of [["text", { text: "second" }], ["a photo", { text: "second", images: [{ data: PNG, mimeType: "image/png" }] }], ["a queued message", { text: "second", mode: "followUp" }, [ORDER[0], ORDER[2], ORDER[1]]]])
	test(`three messages in one answer to an idle session all reach the chat once (second: ${name})`, async t => {
		const home = tempDir("phi-two-"), tokenPath = join(home, "token"); let ctx;
		const { port } = await sessionHub(t, tokenPath, { transports: [], phiHome: home, plugins: [c => { ctx = c; return {}; }] });
		const h = await piSession(t, () => say("ok"), { extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [], home })] });
		await h.session.prompt("/rc");
		const id = h.session.sessionManager.getSessionId(), headers = { authorization: `Bearer ${readFileSync(tokenPath, "utf8").trim()}`, "content-type": "application/json" };
		// Held back here until all three wait at the server, as after a sleep or a lost connection: the next answer carries them together.
		const real = globalThis.fetch; let open; const gate = new Promise(r => { open = r; });
		t.after(() => { globalThis.fetch = real; });
		ctx.queue(id, "start");
		await t.waitFor(() => assert.ok(said().includes("start") && h.session.isIdle), { timeout: 8000, interval: 20 });
		globalThis.fetch = async (u, o) => { if (String(u).includes("/next?")) await gate; return real(u, o); };
		ctx.queue(id, "wake"); // ends the poll that is open now, so the next one waits at the gate
		await t.waitFor(() => assert.ok(said().includes("wake") && h.session.isIdle), { timeout: 8000, interval: 20 });
		const send = async (body, i) => assert.equal((await real(`http://127.0.0.1:${port}/api/sessions/${id}/prompt`, { method: "POST", headers, body: JSON.stringify({ cid: `cid-two-${i}-00`, ...body }) })).status, 202);
		await send({ text: "first" }, 1); await send(second, 2); ctx.queue(id, "third, an alert");
		open();
		const got = () => said().slice(said().indexOf("wake") + 1);
		await t.waitFor(() => assert.equal(got().length, 3), { timeout: 6000, interval: 20 }).catch(() => {});
		assert.deepEqual(got(), order);
		function said() { return h.session.messages.filter(m => m.role === "user").map(m => typeof m.content === "string" ? m.content : m.content.filter(c => c.type === "text").map(c => c.text).join("")); }
	});
