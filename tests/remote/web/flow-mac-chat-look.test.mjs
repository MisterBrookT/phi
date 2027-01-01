// @area ui-phone @speed pr
// @passes-on-base 12-27 the record is unchanged; only the part of a pixel above the first message is left out
// brook 2026-12-26 (on his Mac, after #378 had restyled the chat): the look he had is the look. A change to it needs his yes with a picture first.
// Recorded again 2026-12-27, approved by tools and phi (brook was told of the 4 px): the message box has the edges of the blocks, 4 px wider
// on each side at 1180 and 1920, 6 px narrower on each side at 402 (new in the record); a call's text starts 15 px inside its box, not 8.
// Recorded a third time 2026-12-27, approved by tools on pictures (one wide look, flow-wide-one-look): at 1180 and 1920 the chat is 137 px wider,
// as in the Mac app, and the dark theme's font list has Menlo after Monaco. Nothing else in the record changed.
// 2027-01-02, brook: the Copy button on code and quote blocks is gone; only its own entries left the record.
// Rule, on today's page:
// - at 402, 1180 and 1920, light and dark, the chat, his message row, headings, lists, code, quote, table, a call and the message box have
//   the recorded computed styles (fixtures/mac-chat-look.json; PHI_LOOK_RECORD=1 records again, after his yes);
// - at 402, 1180 and 1920 px ⌘+ and ⌘− change the text size only: the chat and the message box keep their place and width at 12, 13 and 18 px;
// - at every width messages, headings and the message box use the theme's mono font.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { settle, startFakeHub } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
useBrowser();
const file = new URL("../../fixtures/mac-chat-look.json", import.meta.url), record = process.env.PHI_LOOK_RECORD === "1";
const want = record ? {} : JSON.parse(readFileSync(file, "utf8"));
const PARTS = ["#chat", "#messages", ".msg.user", ".msg.user .bubble", ".msg.assistant", ".msg.assistant .bubble", ".rich p", ".rich h2", ".rich ol", ".rich li", ".rich li code", ".rich pre", ".rich pre code", ".rich blockquote", ".table-scroll", ".rich table", ".rich th", ".rich td", ".tool", "#form", "#wsStrip", ".composer>.box", "#input", ".composer>.pi-footer"];
const PROPS = ["display", "position", "flex", "justify-content", "width", "max-width", "margin", "padding", "border", "border-radius", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "font-variant-numeric", "color", "background-color", "box-shadow", "opacity", "white-space"];

// Widths in whole pixels: the record is from a Mac, and Linux draws words 0.1 px wider.
const whole = look => JSON.parse(JSON.stringify(look, (k, v) => k === "width" && /^[\d.]+px$/.test(v) ? `${Math.round(parseFloat(v))}px` : v));

// On a phone these are as wide as their words, which Linux draws a little differently: their width is not compared there.
const BY_WORDS = [".msg.user .bubble", ".table-scroll", ".rich table", ".rich th", ".rich td"];

async function open(t, width, height, colorScheme = "light") {
	const hub = await startFakeHub(remoteAppHtml); t.after(() => hub.close());
	const page = await newPage(t, { viewport: { width, height }, colorScheme });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.locator("#messages").getByText("Looks good, go on").waitFor();
	await page.locator("#input").blur();
	return page;
}

for (const [width, height] of [[402, 874], [1180, 820], [1920, 1080]]) for (const scheme of ["light", "dark"]) {
	test(`${width}px ${scheme}: the chat and the message box look as brook had them`, async t => {
		const page = await open(t, width, height, scheme);
		const got = await page.evaluate(([parts, props]) => Object.fromEntries(parts.map(s => { const e = document.querySelector(s), c = e && getComputedStyle(e); return [s, c && Object.fromEntries(props.map(p => [p, c.getPropertyValue(p)]))]; })), [PARTS, PROPS]);
		for (const s of PARTS) assert.ok(got[s], `${s} is on the page`);
		if (width < 760) for (const s of BY_WORDS) delete got[s].width;
		// 12-27: at its end the chat adds what its height lacks to a whole pixel (toBottom, 09c-chat-lines.ts), always less than 1 px. That is no look; 1 px or more is.
		got["#messages"].padding = got["#messages"].padding.replace(/^0\.\d+px 0px 0px$/, "0px");
		if (record) want[`${width} ${scheme}`] = got; else assert.deepEqual(whole(got), whole(want[`${width} ${scheme}`]));
	});
}
test.after(() => { if (record) writeFileSync(file, `${JSON.stringify(want, null, "\t")}\n`); });

for (const [width, height] of [[402, 874], [1180, 820], [1920, 1080]]) {
	test(`${width}px: the text size keys change the text only; the chat is in the mono font`, async t => {
		const page = await open(t, width, height);
		const look = () => page.evaluate(() => ({
			text: [".msg.assistant .bubble", "#input"].map(s => getComputedStyle(document.querySelector(s)).fontSize),
			place: ["#messages", "#form", ".composer>.box", "#wsStrip", ".composer>.pi-footer"].map(s => { const b = document.querySelector(s).getBoundingClientRect(); return `${s} ${b.x} ${b.width}`; }),
		}));
		const start = await look();
		for (const [size, key, n] of [["13px", "Meta+Minus", 1], ["12px", "Meta+Minus", 1], ["18px", "Meta+Equal", 6]]) {
			for (let i = 0; i < n; i++) await page.keyboard.press(key);
			await settle(page);
			assert.deepEqual(await look(), { text: [size, size], place: start.place });
		}
		const fonts = await page.evaluate(() => {
			const probe = document.body.appendChild(document.createElement("i")); probe.style.fontFamily = "var(--font-mono)";
			const mono = getComputedStyle(probe).fontFamily; probe.remove();
			return { mono, used: [".msg.assistant .bubble", ".msg.user .bubble", ".rich h2", "#input"].map(s => getComputedStyle(document.querySelector(s)).fontFamily) };
		});
		assert.deepEqual(fonts.used, fonts.used.map(() => fonts.mono));
	});
}
