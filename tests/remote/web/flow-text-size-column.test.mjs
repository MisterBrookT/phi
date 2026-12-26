// @area ui-phone @speed pr
// brook 2026-12-26 (on his Mac, after #378): ⌘+ and ⌘− also changed the width of the chat, and the chat had left the mono font.
// Rule: at 402, 1180 and 1920 px, on today's page:
// - ⌘+ and ⌘− change the text size only: the messages, the message box and the rows above it keep their place and width at 12, 13 and 18 px;
// - messages, headings and the message box use the theme's mono font.
import assert from "node:assert/strict";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { settle, startFakeHub } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
useBrowser();
const COLUMN = ["#messages", "#form", ".composer>.box", "#wsStrip", ".composer>.pi-footer"];

for (const [width, height] of [[402, 874], [1180, 820], [1920, 1080]]) {
	test(`${width}px: the text size keys leave the chat's width alone; the chat is in the mono font`, async t => {
		const hub = await startFakeHub(remoteAppHtml); t.after(() => hub.close());
		const page = await newPage(t, { viewport: { width, height } });
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
		await settle(page);
		await page.locator("#messages").getByText("Looks good, go on").waitFor();
		await page.locator("#input").blur();
		const look = () => page.evaluate(sel => ({
			text: getComputedStyle(document.querySelector(".msg.assistant .bubble")).fontSize,
			input: getComputedStyle(document.querySelector("#input")).fontSize,
			column: sel.map(s => { const b = document.querySelector(s)?.getBoundingClientRect(); return `${s} ${b ? `${b.x} ${b.width}` : "missing"}`; }),
		}), COLUMN);
		const press = async (key, n) => { for (let i = 0; i < n; i++) await page.keyboard.press(key); await settle(page); return look(); };

		const start = await look();
		assert.equal(start.text, "14px");
		assert.ok(!start.column.some(x => x.endsWith("missing")), start.column.join(", "));
		for (const [size, key, n] of [["13px", "Meta+Minus", 1], ["12px", "Meta+Minus", 1], ["18px", "Meta+Equal", 6]]) {
			const now = await press(key, n);
			assert.deepEqual([now.text, now.input], [size, size], "the text follows the keys");
			assert.deepEqual(now.column, start.column, `the column at ${size}`);
		}

		const fonts = await page.evaluate(() => {
			const probe = document.body.appendChild(document.createElement("i")); probe.style.fontFamily = "var(--font-mono)";
			const mono = getComputedStyle(probe).fontFamily; probe.remove();
			return { mono, used: [".msg.assistant .bubble", ".msg.user .bubble", ".rich h2", "#input"].map(s => [s, getComputedStyle(document.querySelector(s)).fontFamily]) };
		});
		for (const [s, family] of fonts.used) assert.equal(family, fonts.mono, `${s} is in the theme's mono font`);
	});
}
