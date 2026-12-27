// @area ui-phone @speed pr
// phi 2026-12-26 (#393): Files opened before the session's first read was in stayed empty for good, and with Files open a
// session switch left the previous session's folder in the list, so a tap opened the old session's file.
// Rule: while Files is open, its list is the shown session's folder. A late answer of another session never replaces it, and
// the new list does not take the keyboard. One case per layout: iPhone 402, iPad 1180, monitor 1920.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const other = Object.keys(STATE.details).find(id => id !== "work" && STATE.sessions.some(s => s.id === id));
const folder = id => ({ path: `/tmp/${id}`, home: `/tmp/${id}`, parent: "", entries: [{ name: `${id}.md`, path: `/tmp/${id}/${id}.md`, kind: "markdown", size: 1 }] });

for (const [name, width, height, hasTouch] of [["iPhone", 402, 874, true], ["iPad", 1180, 820, true], ["monitor", 1920, 1080, false]]) {
	const setup = async t => {
		const hub = await startFakeHub(remoteAppHtml), browser = await launch(), asked = [];
		t.after(async () => { await browser.close(); await hub.close(); });
		hub.extra = Object.fromEntries(["work", other].map(id => [`/api/sessions/${id}/files`, () => { asked.push(id); return folder(id); }]));
		const page = await (await browser.newContext({ viewport: { width, height }, hasTouch, reducedMotion: "reduce" })).newPage(), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		const row = id => page.locator(`#fileList .file-row[data-open="/tmp/${id}/${id}.md"]`).waitFor({ timeout: 5000 });
		return { hub, page, asked, errors, row, go: () => page.goto(`${hub.base}/#token=${"t".repeat(32)}`) };
	};

	test(`${name} ${width}: Files opened before the session is there lists its folder once it is`, async t => {
		const { page, asked, errors, row, go } = await setup(t);
		let answer; const held = new Promise(r => { answer = r; });
		await page.route(u => u.pathname === "/api/sessions/work", async r => { await held; await r.continue(); });
		await go(); await page.waitForFunction(() => sessionsLoaded);
		await page.evaluate(() => setFiles(true));
		assert.equal(await page.evaluate(() => !!current), false, "the session is not there yet");
		answer(); await row("work");
		assert.deepEqual(asked, ["work"], "asked once");
		assert.deepEqual(errors, []);
	});

	test(`${name} ${width}: a session switch with Files open lists the new session's folder`, async t => {
		const { hub, page, asked, errors, row, go } = await setup(t);
		await go(); await settle(page); await page.evaluate(() => setFiles(true)); await row("work");
		await page.evaluate(id => { document.activeElement?.blur(); kbd = true; void open(id); }, other);
		await page.waitForFunction(id => current?.id === id, other); assert.equal(await page.evaluate(() => document.body.classList.contains("files-open")), true, "Files stays open");
		await row(other);
		assert.equal(await page.locator("#fileList .file-row").count(), 1, "nothing of the old folder is left");
		assert.equal(await page.evaluate(() => !!document.activeElement?.closest("#filesPanel")), false, "the new list does not take the keyboard");
		assert.deepEqual(asked, ["work", other], "one request per session");
		// Back, with this session's answer late: it must not replace the list of the session switched to meanwhile.
		let late; const held = new Promise(r => { late = r; });
		hub.extra["/api/sessions/work/files"] = async () => { asked.push("work"); await held; return folder("work"); };
		await page.evaluate(() => void open("work")); await page.waitForFunction(() => current?.id === "work");
		await page.waitForFunction(() => !document.querySelector("#fileList .file-row"));
		await page.evaluate(id => void open(id), other); await row(other);
		const got = page.waitForResponse(r => r.url().includes("/sessions/work/files")); late(); await (await got).finished(); await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
		assert.equal(await page.locator(`#fileList [data-open="/tmp/${other}/${other}.md"]`).count(), 1, "the late answer is dropped");
		assert.deepEqual(errors, []);
	});
}
