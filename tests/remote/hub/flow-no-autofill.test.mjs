// @area ui-phone @speed commit
// brook 2026-11-23 (iPad screenshot): Safari keeps popping "AutoFill Contact" above the keyboard while he types a message.
// The composer tells Safari it is not a contact/address field: autocomplete off on the form and the box, and a name with
// "search" in it (Safari's heuristics skip AutoFill for search-like fields; autocomplete=off alone is often ignored).
import test from "node:test";
import assert from "node:assert/strict";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

test("composer opts out of Safari AutoFill: form and textarea autocomplete off, search-like name", () => {
	const form = remoteAppHtml.match(/<form class="composer" id="form"[^>]*>/)[0];
	assert.match(form, /autocomplete="off"/);
	const box = remoteAppHtml.match(/<textarea id="input"[^>]*>/)[0];
	assert.match(box, /autocomplete="off"/);
	assert.match(box, /name="[^"]*search[^"]*"/);
});
