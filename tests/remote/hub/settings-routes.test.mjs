// @area ui-phone @speed commit
// brook 2026-12-27: "there should be a config that make it look like pi roam ... everything toggled into, only show the output,
// instead of stdout everything." Rule: whether the chat shows every step (verbose, the default) or one line per run (precise) is one setting on the Mac for all devices
// (config/settings.json density). A page saves this one value; the hub keeps the rest of the file, tells every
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

test("a page saves the density alone; every page hears it; a wrong value is refused", async t => {
	mkdirSync(join(H, "config")); writeFileSync(file, '{"theme":{"dark":"glass-light"}}');
	const heard = [], hub = settingsHub({ tickMs: 20 })({ publish: (e, d) => heard.push([e, d]) }); t.after(() => hub.close());
	const post = b => hub.route("POST", "/api/density", async () => b);
	assert.deepEqual(hub.initial(), [["density", { density: "verbose" }]], "every step until someone picks precise");
	assert.deepEqual(await post({ density: "precise" }), { status: 200, body: { density: "precise" } });
	assert.deepEqual(saved(), { theme: { dark: "glass-light" }, density: "precise" });
	assert.equal(readConfig().density, "precise");
	assert.deepEqual(heard, [["density", { density: "precise" }]]);
	for (const density of ["standard", 2, "", null, undefined]) assert.equal((await post({ density })).status, 400, String(density));
	assert.equal(saved().density, "precise");
	writeFileSync(file, '{"density":"verbose"}');
	for (let i = 0; i < 100 && heard.length < 2; i++) await new Promise(r => setTimeout(r, 20));
	assert.deepEqual(heard[1], ["density", { density: "verbose" }], "an edit by hand reaches the open pages");
	assert.deepEqual(hub.initial(), [["density", { density: "verbose" }]]);
	assert.equal(hub.route("POST", "/api/other", async () => ({})), undefined);
});

test("the relay forwards this one setting", () => {
	assert.ok(settingsRelayAllowed("/api/density", "POST"));
	for (const [p, m] of [["/api/density", "GET"], ["/api/settings", "POST"], ["/api/density/x", "POST"]]) assert.equal(settingsRelayAllowed(p, m), false);
});
