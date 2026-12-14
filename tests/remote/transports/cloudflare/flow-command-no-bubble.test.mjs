// @area ui-phone @speed pr
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-09 (iPad): typed /talk; the command ran but the page ALSO drew a '/talk' bubble, and while Pi worked it showed
// "Steering: /talk". brook 11-09: "talk mode" belongs in the bottom footer line, not the row above the input.
// A /command never becomes a bubble, a Steering row or a user message; it runs at once, busy or not; talk shows in the footer.
// The full journey (real session + hub + deployed page, iPad and iPhone) is scripts/verify-e2e-talk.mjs (deploy gate).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { relayAllowed } from "../../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { statusPart } from "../../../../plugins/core/screen-state.ts";
import { remoteAppHtml } from "../../../../plugins/remote/web/build.ts";
import { piSession, say } from "../../../helpers/pi-session.mjs";

process.env.PHI_HOME ??= mkdtempSync(join(tmpdir(), "phi-cmd-")); // talk state stays out of ~/.phi
process.env.PHI_CHAT_OFF = "1";


test("the phone's /command route passes the relay (it was refused, so /talk from the iPad/iPhone never ran)", () => {
	assert.ok(relayAllowed("/api/sessions/abc-1/command", "POST"));
	assert.ok(!relayAllowed("/api/sessions/abc-1/command", "GET"));
});

test("page: a /command is sent on its own route before any pending (bubble/Steering) copy is made; footer draws talk", () => {
	const html = remoteAppHtml;
	const submit = html.slice(html.indexOf('$("form").onsubmit'));
	const cmd = submit.indexOf('/command"'), pending = submit.indexOf("pendingPrompts.push");
	assert.ok(cmd > 0 && pending > 0 && cmd < pending, "the /command branch returns before a pending prompt row exists");
	// brook 11-11: one footer model; talk mode is the first notice on line 2 on every screen (footer-slots-phone.test.mjs).
	assert.match(html, /notices\?'<span class="pf-talk pf-notices">'/, "the footer line shows talk mode");
});