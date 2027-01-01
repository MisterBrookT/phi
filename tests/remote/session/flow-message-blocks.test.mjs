// @area ui-phone @speed pr
// @passes-on-base 2027-01-02 taken over from phi's add-on, which tested phi's own code; the code did not change
// brook 2026-12-04: "The phone shows a custom message the same way the Mac does, for every type, by default ... A new message type
// from any plugin must look right on the phone with zero phone-side code." Every custom message is one block drawn by Pi's own box: with
// the plugin's renderer, else Pi's default "[type]". Collapsed is the preview, Ctrl+O's text the full view. No small disclosure line.
import assert from "node:assert/strict";
import test from "node:test";
import { CustomMessageComponent, initTheme } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { injectionMessage, injector } from "../../../plugins/core/inject.ts";
import { recordMessageBox, registerMessageRenderer } from "../../../plugins/core/shown-renderers.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { remoteMessages } from "../../../plugins/remote/session/remote-state.ts";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

initTheme();
recordMessageBox(CustomMessageComponent); // a session hands Pi's message box over; the server does not load Pi
const registered = [], pi = { registerMessageRenderer: type => registered.push(type), on() {}, events: { emit() {}, on() {} } };
// A made-up plugin: its own renderer for one type, phi's injector for another, and a type it never registers.
registerMessageRenderer(pi, "ship-notice", (m, { expanded }) => new Text(expanded ? `[ship] ${m.details.name} landed\n\n${m.content}` : `[ship] ${m.details.name} landed (ctrl+o to expand)`, 0, 0));
injector(pi, "tide-state");
const log = ["cargo is safe", ...Array.from({ length: 40 }, (_, i) => `crate ${i}`)].join("\n");
const ship = { role: "custom", customType: "ship-notice", display: true, timestamp: 1, content: log, details: { name: "Aurora" } };
const fresh = { role: "custom", customType: "brand-new-type", display: true, timestamp: 2, content: "the deploy finished\nall 3 checks green" };
const tide = { role: "custom", timestamp: 3, ...injectionMessage("tide-state", { kind: "tide", summary: "high at noon", text: "[CURRENT TIDE]\nrising" }) };

test("a plugin's message type: its own renderer, collapsed and expanded, for the Mac and the phone", () => {
	assert.ok(registered.includes("ship-notice"), "Pi gets the renderer too");
	const [m] = remoteMessages([ship]);
	assert.equal(m.background, undefined, "no ad-hoc card"); assert.equal(m.html, undefined);
	// The plugin's collapsed heading, then the first ten lines of what it holds back.
	assert.equal(m.block.preview, ["[ship] Aurora landed", "", "cargo is safe", ...Array.from({ length: 9 }, (_, i) => `crate ${i}`), "... (31 more lines, ctrl+o to expand)"].join("\n"));
	assert.match(m.block.full, /^\[ship\] Aurora landed\n\ncargo is safe\ncrate 0\n[\s\S]*crate 39$/, "expanded: the whole text");
});

test("a type nobody registered gets Pi's default block: [type], then its content", () => {
	const [m] = remoteMessages([fresh]);
	assert.equal(m.html, undefined); assert.equal(m.block.preview, "[brand-new-type]\n\nthe deploy finished\nall 3 checks green");
});

useBrowser();
for (const [name, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) test(`page on ${name}: every custom message is a block with content, all of one width`, async t => {
	const token = "b".repeat(32), hub = await startRemoteHub({ token, port: 0 }); t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`, messages = [...remoteMessages([{ role: "user", content: "go", timestamp: 0 }, ship, fresh, tide]), { id: "z", role: "assistant", text: "ok" }];
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "x", named: true, cwd: "/tmp", busy: false, messages }) });
	const page = await newPage(t, { viewport, hasTouch: name !== "monitor" });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; localStorage.phiExpandAll = "0"; });
	await page.goto(`${base}/#token=${token}`);
	await page.waitForFunction(() => document.querySelectorAll("details.msgblock").length === 3);
	const blocks = page.locator("details.msgblock"), texts = await blocks.allInnerTexts();
	assert.match(texts[0], /\[ship\] Aurora landed[\s\S]*cargo is safe/); assert.match(texts[1], /\[brand-new-type\][\s\S]*the deploy finished/);
	assert.match(texts[2], /^\[tide\]\n\nhigh at noon\n\n\[CURRENT TIDE\]/, "the summary once, then the text");
	assert.equal(await page.locator("details.inject, details.loop-ctx.quiet").count(), 0, "no small disclosure line");
	const widths = await blocks.evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().width)));
	assert.ok(widths.every(w => w === widths[0] && w <= viewport.width), `one width, within the page (${widths})`);
});
