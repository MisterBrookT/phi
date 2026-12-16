// @area relay/pins @speed pr @deploy
// @passes-on-base 12-13: a load-only flake (fixed 300 ms sleep for the sidebar slide, red at background priority); same checks
// brook 2026-12-11: "every tab is a terminal (ghostty-web, xterm.js fallback), Otty-like sidebar and details panel, and the
// chat page gets deleted." The terminal page is the phi server's default page on the Mac app, iPad and iPhone. Ported from
// phi-exp's acceptance set, plus: the page needs the login, and a pi session from the state log shows in the sidebar.
// Rule: each case runs at iPhone 402, iPad 1180 and monitor 1920, on a hermetic hub with its own pty host and state log.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

// The page lists pi sessions from the state log (state/index.ts root); a session started by this process is alive.
const dir = mkdtempSync(join(tmpdir(), "phi-term-"));
process.env.STATE_EVENTS = join(dir, "events");
const { emit } = await import("../../../state/index.ts");
// Its pid is an orphaned sleep (parent = launchd), not this process: run from a tmux pane (an agent, brook's shell) this
// process's ancestors include tmux, so the page attached to that pane instead of typing the resume line (12-12).
const outside = Number(execFileSync("sh", ["-c", "sleep 600 >/dev/null 2>&1 & echo $!"], { encoding: "utf8" }).trim());
process.on("exit", () => { try { process.kill(outside); } catch {} });
emit("session", "S-outside", "started", { fields: { pid: outside, name: "outside-pi", cwd: "/tmp" } });
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");

const token = "t".repeat(32), browser = useBrowser();
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

async function open(t, viewport, q = "") {
	const page = await newPage(t, { viewport }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${base}/v2/${q}#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
	await page.evaluate(() => window.__newTab({ cwd: "/tmp" }));
	await page.waitForTimeout(500);
	return { page, errors };
}
const text = page => page.evaluate(() => {
	const tab = [...window.__tabs.values()].find(x => x.el.classList.contains("on")), b = tab.t.buffer.active, out = [];
	// Soft-wrapped rows join back into one line: with the hermetic HOME the shell's default prompt is long, and at iPhone
	// width the pre-typed resume line wrapped mid-word, so a per-row join split it (12-14).
	for (let y = 0; y < b.length; y++) { const l = b.getLine(y), s = l?.translateToString(true) ?? ""; if (l?.isWrapped && out.length) out[out.length - 1] += s; else out.push(s); }
	return out.join("\n");
});
async function waitText(page, re, ms = 15000) {
	for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(100)) { const s = await text(page); if (re.test(s)) return s; }
	assert.fail(`no ${re} in\n${(await text(page)).slice(-1500)}`);
}
const active = page => page.evaluate(() => [...window.__tabs.values()].find(x => x.el.classList.contains("on")).id);
const sh = (page, line) => page.keyboard.type(line + "\n");

test("login: no token, no terminal (API, socket, page)", async t => {
	assert.equal((await fetch(`${base}/api/term/tabs`)).status, 401);
	assert.equal((await fetch(`${base}/api/term/tabs`, { headers: { authorization: "Bearer nope" } })).status, 401);
	const refused = await new Promise(r => { const ws = new WebSocket(`ws://127.0.0.1:${hub.port}/api/term/ws/1?token=nope`); ws.onopen = () => r(false); ws.onerror = () => r(true); });
	assert.ok(refused, "a socket with a wrong token is refused");
	const page = await newPage(t, { viewport: { width: 1180, height: 820 } });
	await page.goto(base + "/v2/");
	await page.locator("#login").waitFor();
	assert.equal(await page.evaluate(() => document.body.dataset.ready || ""), "");
});

for (const [device, viewport] of [["iphone", { width: 402, height: 874 }], ["iphone-390", { width: 390, height: 844 }], ["ipad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${device}: a shell runs; ⌘T opens a tab in the same folder; the title shows the tab name`, async t => {
		const { page, errors } = await open(t, viewport);
		await sh(page, 'cd /usr/share && echo h""i');
		await waitText(page, /^hi$/m);
		const first = await active(page);
		await page.keyboard.press("Meta+t");
		await page.waitForFunction(f => [...window.__tabs.values()].some(x => x.id !== f && x.el.classList.contains("on")), first);
		await page.waitForTimeout(800);
		await sh(page, "echo cwd=$PWD");
		await waitText(page, /^cwd=\/usr\/share$/m);
		await page.waitForFunction(() => document.title && document.title === document.getElementById("wtitle").textContent && document.title !== "phi", null, { timeout: 5000 });
		assert.deepEqual(errors, []);
	});

	test(`${device}: reload keeps the tab and its scrollback`, async t => {
		const { page, errors } = await open(t, viewport);
		const id = await active(page), mark = `mark-${device}`;
		await sh(page, `seq 1 3000; echo ${mark}`);
		await waitText(page, new RegExp(`^${mark}$`, "m"));
		await page.reload();
		await page.waitForFunction(() => document.body.dataset.ready === "1");
		assert.equal(await active(page), id, "the same tab comes back (?tab=)");
		assert.match(await waitText(page, new RegExp(`^${mark}$`, "m")), /^1500$/m, "scrollback replayed");
		await sh(page, "echo still-alive");
		await waitText(page, /^still-alive$/m);
		assert.deepEqual(errors, []);
	});

	test(`${device}: a pi session from the state log shows in the sidebar; one-line rows; details panel`, async t => {
		const { page, errors } = await open(t, viewport);
		if (device.startsWith("iphone")) {
			assert.ok((await page.locator("#side").boundingBox()).x < 0, "iPhone: the sidebar waits off-screen");
			// Waits for the slide (.18s transition) to end: a fixed 300 ms was too short at the nightly's background priority (12-12).
			await page.click("#btn-side");
			await page.waitForFunction(() => document.getElementById("side").getBoundingClientRect().x >= 0, null, { timeout: 5000 }).catch(() => {});
			assert.ok((await page.locator("#side").boundingBox()).x >= 0, "and slides in from its button");
		}
		const row = page.locator("#rows .row.outside", { hasText: "outside-pi" });
		await row.waitFor({ timeout: 10000 });
		for (const [rh, th] of await page.$$eval("#rows .row", r => r.map(x => [x.getBoundingClientRect().height, x.querySelector(".title").getBoundingClientRect().height]))) {
			assert.ok(rh <= 40, `row ${rh}px`); assert.ok(th < 20, `one-line title (${th}px)`);
		}
		if (!device.startsWith("iphone")) {
			await page.locator("#dbody h4", { hasText: "Working Directory" }).waitFor();
			assert.deepEqual(await page.$$eval("#dtabs .dtab[draggable]", b => b.map(x => x.title)), ["Info", "Board", "Git", "Files"]);
		}
		// Not attachable here (no tmux): a shell in its folder with the resume line typed, not run.
		await row.click();
		await waitText(page, /pi --session S-outside/);
		assert.deepEqual(errors, []);
	});
}

// brook 2026-12-12: "board is a plugin ... New board from the + menu." A kind with a plus label shows in the sidebar's +
// menu next to New Terminal; with none, + opens a terminal straight away (unchanged).
for (const [device, viewport] of [["iphone", { width: 402, height: 874 }], ["ipad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${device}: + lists the kinds that offer a new tab`, async t => {
		const { page, errors } = await open(t, viewport);
		await page.evaluate(() => tabKind({ id: "fake", label: "Fake", plus: "New Fake", list: async () => [], open: async () => ({ id: "fake-1" }),
			mount: async (info, el) => { el.textContent = "FAKE"; return { id: info.id, focus() {}, resize() {}, dispose() {}, close() {} }; } }));
		await page.evaluate(() => document.getElementById("side-new").click());
		assert.deepEqual(await page.locator(".menu button").allTextContents(), ["New Terminal", "New Fake"]);
		await page.locator('.menu button[data-item="New Fake"]').click();
		await page.waitForFunction(() => window.__tabs.get("fake-1")?.el.classList.contains("on"));
		assert.deepEqual(errors, []);
	});
}

test("xterm.js fallback (?engine=xterm) runs the same shell", async t => {
	const { page, errors } = await open(t, { width: 1180, height: 820 }, "?engine=xterm");
	assert.equal(await page.evaluate(() => window.__engine), "xterm");
	await sh(page, 'echo x""t');
	await waitText(page, /^xt$/m);
	assert.deepEqual(errors, []);
});

test("terminal assets are served (engines, font); unknown ones are 404", async () => {
	for (const [n, type] of [["ghostty.js", /javascript/], ["xterm.js", /javascript/], ["xterm.css", /css/], ["mono.woff2", /font/]]) {
		const r = await fetch(`${base}/term/${n}`);
		assert.equal(r.status, 200, n); assert.match(r.headers.get("content-type"), type, n);
	}
	assert.equal((await fetch(`${base}/term/nope.js`)).status, 404);
});
