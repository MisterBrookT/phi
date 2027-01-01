// @area ui-phone @speed pr
// @passes-on-base public prep 2026-12-11: only the fixture names/IPs changed (made-up name, doc IP); behavior is the same
// brook 11-05: drafts must reach the iPhone/iPad clipboard. ⌘⇧V (was a top-bar button until 11-17) pulls what an agent put there with pbcopy.
import assert from "node:assert/strict";
import test from "node:test";
import { webkit } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { remoteMessages } from "../../../plugins/remote/session/remote-state.ts";
import { relayAllowed } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";

const draft = "Hi Dana Kim,\nthe v1.1.8 build is ready.";
const raw = [
	{ role: "user", content: "draft it", timestamp: 1 },
	{ role: "assistant", content: [{ type: "text", text: "Here is the draft:\n\n```\n" + draft + "\n```\n\nOr shorter:\n\n> Ready for merge." }], timestamp: 2 },
];

test("the relay lets the phone read the Mac clipboard", () => {
	assert.equal(relayAllowed("/api/clipboard", "GET"), true);
	assert.equal(relayAllowed("/api/clipboard", "POST"), false);
});

for (const [name, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`copy on ${name}: blocks have no button, their text is selected by hand; Mac clipboard pull`, async (t) => {
		const tk = "c".repeat(32);
		const hub = await startRemoteHub({ token: tk, port: 0, readClipboard: async () => "from the Mac: pbcopy text" });
		const browser = await webkit.launch();
		t.after(async () => { await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${tk}` }, body: JSON.stringify({ name: "x", named: true, cwd: "/tmp", busy: false, messages: remoteMessages(raw) }) });
		const ctx = await browser.newContext({ viewport, hasTouch: name !== "monitor", serviceWorkers: "block" });
		const page = await ctx.newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; window.__copied = []; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (s) => { window.__copied.push(s); } } }); });
		await page.goto(`${base}/#token=${tk}`);
		// brook 2027-01-02: no Copy button on a block (it covered characters); nothing lies on the text, and a drag over it selects it.
		const block = page.locator(".msg.assistant :is(pre, blockquote)"); await block.first().waitFor();
		assert.equal(await block.count(), 2); assert.equal(await page.locator(".msg.assistant button").count(), 0);
		for (const [i, text] of [[0, draft], [1, "Ready for merge."]]) {
			const at = await block.nth(i).evaluate(e => {
				const r = document.createRange(); r.selectNodeContents(e.querySelector("code, p")); const l = [...r.getClientRects()].filter(x => x.width), a = l[0], z = l.at(-1);
				return { select: getComputedStyle(e.querySelector("code, p")).webkitUserSelect, clear: l.every(x => [x.left + 1, x.right - 1].every(X => e.contains(document.elementFromPoint(X, x.top + x.height / 2)))), from: [a.left + 1, a.top + a.height / 2], to: [z.right + 2, z.top + z.height / 2] };
			});
			assert.equal(at.select, "text"); assert.ok(at.clear, "nothing covers the text");
			await page.mouse.move(...at.from); await page.mouse.down(); await page.mouse.move(...at.to, { steps: 5 }); await page.mouse.up();
			assert.equal((await page.evaluate(() => String(getSelection()))).trim(), text);
		}
		await page.evaluate(() => getSelection().removeAllRanges());
		await page.evaluate(() => Promise.allSettled(document.getAnimations().map(a => a.effect.getComputedTiming().iterations === Infinity ? 0 : a.finished)));
		await page.screenshot({ path: `.shots/copy-${name}.png` });
		await page.keyboard.press("Meta+Shift+KeyV"); // brook 11-17: no top bar; ⌘⇧V pulls the Mac clipboard
		await page.waitForFunction(() => window.__copied.length === 1);
		assert.equal((await page.evaluate(() => window.__copied))[0], "from the Mac: pbcopy text");
	});
}
