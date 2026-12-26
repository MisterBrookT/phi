// @area relay/pins @speed pr
// @passes-on-base 2026-12-27 only the setup: the tabs come from the config file, a whole list can no longer be posted
// @passes-on-base a flake fix: on an idle Mac the stale line rarely wins the race, so the base passes here too
// brook 2026-12-19 (v2 audit, before switching to the New page): "images and pasting: paste an image and text into the
// composer/terminal". A terminal ignored a pasted image (ghostty-web reads only text/plain).
// Rule: an image pasted into a terminal is saved on the Mac (POST /api/term/upload, in 1 MB pieces like the chat
// page's large files, into the hub's uploads folder) and its path is pasted into the terminal, as a Mac terminal does
// with a dropped file, so pi reads it. Text pastes as text. Over the relay the route is allowed. One case per layout
// (iPhone 402, iPad 1180, monitor 1920).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { setInspTabs } from "../../helpers/insp-tabs.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-paste-"));
process.env.SHELL = "/bin/bash";
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { inspectorHub } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const { termRelayAllowed } = await import("../../../plugins/remote/hub/term-proxy.ts");
const token = "p".repeat(32), browser = useBrowser(), uploads = join(dir, "uploads");
const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
let hub, base, beat;
// One session with the inspector's Terminal tab: its shell is the terminal pasted into.
const put = () => fetch(`${base}/agent/A`, { method: "PUT", headers, body: JSON.stringify({ name: "alpha", named: true, cwd: dir, busy: false, messages: [] }) });
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), plugins: [inspectorHub()], uploadsDir: uploads, termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`;
	setInspTabs([["Terminal", "terminal"]]);
	await put(); beat = setInterval(() => void put().catch(() => {}), 3000); });
test.after(async () => { clearInterval(beat); await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

// The screen with wrapped rows joined back into their lines.
const screen = page => page.evaluate(() => { const t = termViews.get("sh:A")?.t; if (!t) return ""; const b = t.buffer.active; let s = ""; for (let y = 0; y < b.length; y++) { const l = b.getLine(y); if (y && !l?.isWrapped) s += "\n"; s += l?.translateToString(true) ?? ""; } return s; });
async function waitText(page, re, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { const s = await screen(page); const m = re.exec(s); if (m) return m; await page.waitForTimeout(150); } assert.match(await screen(page), re); }
// A paste event as the browser fires it on the terminal's input.
const paste = (page, kind) => page.evaluate(async kind => {
	const el = document.querySelector(".term-tab textarea") || document.activeElement, dt = new DataTransfer();
	if (kind === "image") { const c = document.createElement("canvas"); c.width = 600; c.height = 600; const g = c.getContext("2d"); for (let i = 0; i < 4000; i++) { g.fillStyle = `hsl(${i % 360},80%,${i % 90}%)`; g.fillRect((i * 37) % 600, (i * 91) % 600, 9, 9); }
		dt.items.add(new File([await new Promise(ok => c.toBlob(ok, "image/png"))], "shot.png", { type: "image/png" })); }
	else dt.setData("text/plain", "echo pasted-$((1+1))");
	el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, kind);

test("relay: the upload route is allowed", () => assert.equal(termRelayAllowed("/api/term/upload", "POST"), true));

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${layout} ${viewport.width}: an image pasted into a terminal is saved and its path pasted; text pastes as text`, { timeout: 120000 }, async t => {
		const page = await newPage(t, { viewport, hasTouch: viewport.width < 1400 }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "A"; localStorage.phiTermPick = "shell"; });
		await page.goto(`${base}/#token=${token}`);
		await page.waitForFunction(() => INSP_TABS.includes("terminal") && current?.id === "A", null, { timeout: 30000 });
		await page.evaluate(() => inspGo({ type: "open", tab: "terminal" }));
		await page.waitForFunction(() => termViews.get("sh:A")?.up, null, { timeout: 30000 });
		// brook 12-20 (flaky on CI, monitor case): all three layouts share one shell, so it still shows the earlier case's
		// line; matching it raced this case's own upload. Each case clears the screen and tags its lines.
		await page.evaluate(() => termViews.get("sh:A").t.focus());
		await page.keyboard.type("clear"); await page.keyboard.press("Enter");
		await waitText(page, /^(?![\s\S]*got:)[\s\S]*$/);
		await paste(page, "text"); await page.keyboard.press("Enter");
		await waitText(page, /^pasted-2$/m);
		const tag = `${layout}-${viewport.width}`;
		await page.keyboard.type(`echo ${tag}:`);
		await paste(page, "image");
		await waitText(page, new RegExp(`echo ${tag}:\\S+shot(-\\d+)?\\.png`));
		await page.keyboard.press("Enter");
		const m = await waitText(page, new RegExp(`^${tag}:(\\S+shot(?:-\\d+)?\\.png)\\s*$`, "m"));
		const file = m[1].replace(/\\/g, "");
		assert.ok(file.startsWith(uploads + "/"), `saved in the uploads folder: ${file}`);
		assert.ok(existsSync(file), "the file is on the Mac");
		assert.deepEqual([...readFileSync(file).subarray(1, 4)].map(c => String.fromCharCode(c)).join(""), "PNG", "the image as pasted");
		assert.deepEqual(errors, []);
	});
}
