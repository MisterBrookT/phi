// @area ui-phone @speed pr
// brook 11-11 (via 4u): "Footer: GO." Phone footer gets the same fields from phoneFooter(), so all screens render one
// model: line 1 path, line 2 metrics | notices | model. links.json never shows.
// brook 11-17: "for footer simplicity, no need for 'remote on' on ipad/iphone side, no need for 'memory', remove them.
// If mac side have it, also remove it, keep consistent." One case per layout (iPhone 402, iPad 1180).
// brook 2026-11-24: "no need for goal and pin, time proves it; todo is goal actually; remove these." No pins, no goal
// state on line 1, even if an old Mac still sends them.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { parseHTML } from "linkedom";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

// What phoneFooter() ships for the shot fixture (footer-slots-mac.test.mjs checks the Mac side), plus stale fields an
// older Mac build could still send (pins, state, memory): none of them may show.
const footer = { pins: [{ label: "Kairos cookbook", url: "http://localhost:3330" }], state: "goal on, 1/10", memory: true, notices: "Working late until 22:09", right: "(anthropic) claude-opus" };
const pinned = [{ title: "Kairos review", short: "Kairos review", url: "http://localhost:3301/kairos/results-preview", kind: "link" }];

// brook 11-27 (test audit step 6): the rule is checked on the page's own piFooterHtml(), no browser; one iPad smoke below.
test("piFooterHtml: one row, path first, then metrics, notices and model; no pins, goal, links, remote on or Memory", () => {
	const fn = n => remoteAppHtml.match(new RegExp(`function ${n}\\([^)]*\\)\\{[^\\n]*(?:\\n(?!function |/\\*|let |addEventListener|document)[^\\n]*)*`))[0];
	const escSrc = remoteAppHtml.match(/const esc=[^\n]*/)[0].split(/;(?=const |function )/)[0];
	const piFooterHtml = new Function(`${escSrc}${fn("shortPath")};${fn("piFooterLine")};${fn("piFooterHtml")};return piFooterHtml`)();
	const { document } = parseHTML(`<div id="f">${piFooterHtml(footer, "/tmp/phi")}</div>`);
	// brook 12-20: one row (flow-footer-one-line.test.mjs); it starts with the path.
	const [l1] = [...document.querySelectorAll(".pf-row")].map(e => e.textContent.replace(/\s+/g, " ").trim()), l2 = l1;
	assert.match(l1, /^\/tmp\/phi/, `the row starts with the path: ${l1}`);
	assert.doesNotMatch(l1 + l2, /Kairos|Experiments|goal on|queued/);
	assert.doesNotMatch(l1 + l2, /remote on|Memory/, "brook 11-17: no remote on, no Memory (even if a stale memory flag arrives)");
	assert.match(l2, /Working late until 22:09.*claude-opus/);
	assert.equal(document.querySelectorAll(".pf-pin, .pf-state").length, 0);
});

for (const [layout, viewport] of [["iPad", { width: 1180, height: 820 }]]) {
	test(`phone footer (${layout}): one row, path first, then metrics, notices and model; no pins, goal, links, remote on or Memory`, async (t) => {
		const token = "f".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "work", named: true, cwd: "/tmp/phi", busy: false, pinned, footer, messages: [{ id: "m", role: "user", text: "hello" }] }) });
		const page = await browser.newPage({ viewport, hasTouch: true });
		const errors = []; page.on("pageerror", (e) => errors.push(e.message));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`);
		await page.getByText("hello").waitFor();
		const f = page.locator("#piFooter");
		await f.getByText(/Working late until 22:09/).waitFor();
		assert.equal(await f.isVisible(), true);
		const [l1] = (await f.locator(".pf-row").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim()), l2 = l1;
		assert.match(l1, /^\/tmp\/phi/, `the row starts with the path: ${l1}`);
		assert.doesNotMatch(l1 + l2, /Kairos|Experiments|goal on|queued/);
		assert.doesNotMatch(l1 + l2, /remote on|Memory/, "brook 11-17: no remote on, no Memory (even if a stale memory flag arrives)");
		assert.match(l2, /Working late until 22:09.*claude-opus/);
		assert.equal(await page.locator("#pinnedChip, .pf-pin, .pf-state").count(), 0);
		assert.deepEqual(errors, []);
	});
}
