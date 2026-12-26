// @area ui-phone @speed commit
// brook 2026-12-27: "there should be a config that make it look like pi roam ... everything toggled into, only show the output,
// instead of stdout everything." Rule: how much of each turn the chat shows is one setting on the Mac for all devices
// (config/settings.json chat.detail, 1-4, default 4). A page saves this one value; the hub keeps the rest of the file, tells every
// open page at once, tells a page that connects, and sees an edit made by hand. The relay forwards this route and no other setting.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const H = process.env.PHI_HOME = mkdtempSync(join(tmpdir(), "phi-detail-")), file = join(H, "config", "settings.json");
const { settingsHub, settingsRelayAllowed } = await import("../../../plugins/remote/hub/settings-routes.ts");
const { readConfig } = await import("../../../plugins/core/config.ts");
const saved = () => JSON.parse(readFileSync(file, "utf8"));

test("a page saves the chat detail alone; every page hears it; a wrong value is refused", async t => {
	mkdirSync(join(H, "config")); writeFileSync(file, '{"theme":{"dark":"glass-light"}}');
	const heard = [], hub = settingsHub({ tickMs: 20 })({ publish: (e, d) => heard.push([e, d]) }); t.after(() => hub.close());
	const post = b => hub.route("POST", "/api/chat-detail", async () => b);
	assert.deepEqual(hub.initial(), [["chat-detail", { detail: 4 }]], "every step until someone picks another level");
	assert.deepEqual(await post({ detail: 2 }), { status: 200, body: { detail: 2 } });
	assert.deepEqual(saved(), { theme: { dark: "glass-light" }, chat: { detail: 2 } });
	assert.equal(readConfig().chat.detail, 2);
	assert.deepEqual(heard, [["chat-detail", { detail: 2 }]]);
	for (const detail of [0, 5, 2.5, "2", null, undefined]) assert.equal((await post({ detail })).status, 400, String(detail));
	assert.equal(saved().chat.detail, 2);
	writeFileSync(file, '{"chat":{"detail":3}}');
	for (let i = 0; i < 100 && heard.length < 2; i++) await new Promise(r => setTimeout(r, 20));
	assert.deepEqual(heard[1], ["chat-detail", { detail: 3 }], "an edit by hand reaches the open pages");
	assert.deepEqual(hub.initial(), [["chat-detail", { detail: 3 }]]);
	assert.equal(hub.route("POST", "/api/other", async () => ({})), undefined);
});

test("the relay forwards this one setting", () => {
	assert.ok(settingsRelayAllowed("/api/chat-detail", "POST"));
	for (const [p, m] of [["/api/chat-detail", "GET"], ["/api/settings", "POST"], ["/api/chat-detail/x", "POST"]]) assert.equal(settingsRelayAllowed(p, m), false);
});
