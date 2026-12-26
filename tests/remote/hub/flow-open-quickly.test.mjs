// @area ui-phone @speed pr
// brook 2026-12-18 (otty top 5, item 2): "quick open scopes: files, folders, conversations, transcript text, in the existing
// palette/switcher. Data: files and folders from the session cwd (the files feature's API), conversations from the hub's
// session list and history (reuse the existing history search, don't index anew). A scope prefix or a tab row in the
// palette, like Otty's Open Quickly."
// The switcher (⌘⇧O) has a tab row: Sessions, Files, Folders, Conversations, Text. Tab / ⇧Tab cycles it; each open starts on Sessions. Files and Folders
// walk the session's folder through listRemoteFiles (same path rules as the Files panel); Conversations are live sessions
// plus GET /api/past, a pick resumes through POST /api/resume; Text searches history.db read-only (phi-personal's history
// plugin writes it; POST so the words stay out of the access log).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { openQuicklyHub, openQuicklyRelayAllowed } from "../../../plugins/remote/hub/open-quickly.ts";

/** Wait for a hub-side effect of a page action (the page's POST lands after the switcher closes). */
async function until(ok, ms = 5000) { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error("timed out"); await new Promise(r => setTimeout(r, 20)); } }
const token = "q".repeat(32), auth = { authorization: `Bearer ${token}` };

let made = 0;
function fixture() {
	const id = `past${++made}`; // each hub its own session: starts are noted per id for the whole Mac
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "phi-oq-"))), home = join(dir, "home"), proj = join(home, "proj");
	for (const d of ["src/app", "docs/guides", "node_modules/left-pad", ".git"]) mkdirSync(join(proj, d), { recursive: true });
	writeFileSync(join(proj, "src/app/main.ts"), "x"); writeFileSync(join(proj, "docs/guides/setup.md"), "# setup");
	writeFileSync(join(proj, "node_modules/left-pad/index.js"), "x"); writeFileSync(join(proj, ".git/config"), "x");
	const old = join(home, "old"), sessions = join(dir, "sessions"), sdir = join(sessions, "--old--"); mkdirSync(old); mkdirSync(sdir, { recursive: true });
	const past = join(sdir, `2026-12-01T00-00-00-000Z_${id}.jsonl`);
	writeFileSync(past, [{ type: "session", id, cwd: old }, { type: "session_info", name: "budget review" }, { type: "message", message: { role: "user", content: "check the zebracorn budget" } }].map(e => JSON.stringify(e)).join("\n") + "\n");
	// history.db as phi-personal's history plugin writes it (plugins/history/store.ts): files, docs, fts (trigram).
	const historyDb = join(dir, "history.db"), db = new DatabaseSync(historyDb);
	db.exec(`CREATE TABLE files(path TEXT PRIMARY KEY, offset INTEGER, ino INTEGER, session TEXT, name TEXT);
		CREATE TABLE docs(rowid INTEGER PRIMARY KEY, file TEXT, entry TEXT, at TEXT, role TEXT, text TEXT);
		CREATE VIRTUAL TABLE fts USING fts5(text, content='docs', content_rowid='rowid', tokenize='trigram');`);
	db.prepare("INSERT INTO files VALUES (?,?,?,?,?)").run(past, 0, 0, id, "budget review");
	const r = db.prepare("INSERT INTO docs(file, entry, at, role, text) VALUES (?,?,?,?,?)").run(past, "e1", "2026-12-01T00:01:00.000Z", "assistant", "We moved the zebracorn budget to the second quarter after the review.");
	db.prepare("INSERT INTO fts(rowid, text) VALUES (?,?)").run(r.lastInsertRowid, "We moved the zebracorn budget to the second quarter after the review.");
	db.close();
	return { id, dir, home, proj, old, sessions, past, historyDb };
}

test("hub: files and folders of the session's folder, transcript text from history.db, relay rules", async t => {
	const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
	const hub = await startRemoteHub({ token, port: 0, home: f.home, sessionsDir: f.sessions, plugins: [openQuicklyHub({ home: f.home, historyDb: f.historyDb })] });
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "work", named: true, cwd: f.proj, messages: [] }) });
	const tree = await (await fetch(`${base}/api/open/files/s1`, { headers: auth })).json();
	const rels = tree.entries.map(e => e.rel).sort();
	assert.deepEqual(rels, ["docs", "docs/guides", "docs/guides/setup.md", "src", "src/app", "src/app/main.ts"], "no node_modules, no dot folders");
	assert.equal(tree.entries.find(e => e.rel === "src/app").dir, true);
	assert.equal((await fetch(`${base}/api/open/files/nope`, { headers: auth })).status, 404);
	const text = await (await fetch(`${base}/api/open/text`, { method: "POST", headers: auth, body: JSON.stringify({ q: "zebracorn budget" }) })).json();
	assert.equal(text.hits.length, 1);
	assert.equal(text.hits[0].file, f.past);
	assert.equal(text.hits[0].name, "budget review");
	assert.match(text.hits[0].snippet, /zebracorn budget/);
	assert.deepEqual((await (await fetch(`${base}/api/open/text`, { method: "POST", headers: auth, body: JSON.stringify({ q: "zz" }) })).json()).hits, [], "under 3 letters: nothing");
	assert.ok(openQuicklyRelayAllowed("/api/open/files/s1", "GET") && openQuicklyRelayAllowed("/api/open/text", "POST"));
	assert.ok(!openQuicklyRelayAllowed("/api/open/text", "GET"));
});

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`Open Quickly scopes (${layout}): tab row, files, folders, conversations, transcript text`, async t => {
		const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
		const launched = [];
		// The Pi of a resumed session registers, and is closed again before the next pick.
		const comesAndGoes = async () => { const at = `http://127.0.0.1:${hub.port}/agent/${f.id}`; await fetch(at, { method: "PUT", headers: auth, body: JSON.stringify({ name: "budget review", named: true, cwd: f.old, messages: [] }) }); await fetch(`${at}?closed=1`, { method: "DELETE", headers: auth }); };
		const hub = await startRemoteHub({ token, port: 0, home: f.home, sessionsDir: f.sessions, launch: async (d, s) => { await comesAndGoes(); launched.push([d, s]); }, plugins: [openQuicklyHub({ home: f.home, historyDb: f.historyDb })] });
		const browser = await chromium.launch({ headless: true, ...(process.env.PHI_TEST_BROWSER_PATH ? { executablePath: process.env.PHI_TEST_BROWSER_PATH } : {}) });
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "work", named: true, cwd: f.proj, busy: false, messages: [{ id: "m", role: "user", text: "in work" }] }) });
		const page = await browser.newPage({ viewport, hasTouch: layout !== "monitor" });
		const errors = []; page.on("pageerror", e => errors.push(e.message));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`);
		await page.getByText("in work").waitFor();
		const firstOption = () => page.locator('#switcherList [role="option"][aria-selected="true"] b').textContent();
		const waitFirst = re => page.waitForFunction(src => new RegExp(src).test(document.querySelector('#switcherList [role="option"][aria-selected="true"] b')?.textContent || ""), re.source, { timeout: 5000 });

		await page.locator("#input").focus();
		await page.keyboard.press("Meta+Shift+KeyO");
		const tabs = page.getByRole("tablist", { name: "Search in" });
		await tabs.waitFor();
		assert.deepEqual(await tabs.getByRole("tab").allTextContents(), ["Sessions", "Files", "Folders", "Conversations", "Text"]);
		assert.equal(await tabs.getByRole("tab", { selected: true }).textContent(), "Sessions");
		// The row fits the switcher at every width (it scrolls sideways on a phone rather than overflowing the page).
		const fits = await page.evaluate(() => { const r = document.querySelector('#switcher [role="tablist"]').getBoundingClientRect(), s = document.getElementById("switcher").getBoundingClientRect(); return r.left >= s.left - 1 && r.right <= s.right + 1; });
		assert.ok(fits, "tab row inside the switcher");

		// Files: Tab moves to the next scope; fuzzy on the path relative to the session folder; ⏎ opens the file.
		await page.keyboard.press("Tab");
		assert.equal(await tabs.getByRole("tab", { selected: true }).textContent(), "Files");
		assert.equal(await page.evaluate(() => document.activeElement.id), "switcherInput", "focus stays in the box");
		await page.keyboard.type("setup");
		await waitFirst(/setup\.md/);
		assert.match(await page.locator('#switcherList [aria-selected="true"] small').textContent(), /docs\/guides/);
		await page.keyboard.press("Enter");
		await page.locator("#fileView:not([hidden])").waitFor();
		assert.equal(await page.locator("#fileTitle").textContent(), "setup.md");
		await page.locator("#closeFile").click();

		// Folders: a click on the tab; the pick opens Files at that folder.
		await page.keyboard.press("Meta+Shift+KeyO");
		await tabs.getByRole("tab", { name: "Folders" }).click();
		await page.locator("#switcherInput").fill("guides");
		await waitFirst(/^guides$/);
		assert.equal(await page.locator('#switcherList [role="option"]', { hasText: "main.ts" }).count(), 0, "folders only");
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => document.querySelector("#fileCrumbs")?.textContent.includes("guides"), null, { timeout: 5000 });

		// Conversations: live and past sessions; ⇧Tab from Text wraps; a past one resumes in its folder.
		await page.keyboard.press("Meta+Shift+KeyO");
		await tabs.getByRole("tab", { name: "Text" }).click();
		await page.keyboard.press("Shift+Tab");
		assert.equal(await tabs.getByRole("tab", { selected: true }).textContent(), "Conversations");
		await page.locator("#switcherInput").fill("budget");
		await waitFirst(/budget review/);
		assert.deepEqual(await page.locator('#switcherList [role="option"] b').allTextContents(), ["budget review"]);
		await page.locator("#switcherInput").fill("");
		await page.waitForFunction(() => [...document.querySelectorAll('#switcherList [role="option"] b')].map(b => b.textContent).join("|") === "work|budget review", null, { timeout: 5000 });
		await page.locator("#switcherInput").fill("budget");
		await waitFirst(/budget review/);
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => document.getElementById("switcher").hidden);
		await until(() => launched.length === 1);
		assert.deepEqual(launched, [[f.old, f.past]], "resumed the saved session in its own folder");

		// Text: transcript full text from history.db, the snippet shows where it matched; ⏎ resumes that session.
		await page.keyboard.press("Meta+Shift+KeyO");
		await tabs.getByRole("tab", { name: "Text" }).click();
		await page.locator("#switcherInput").fill("second quarter");
		await waitFirst(/budget review/);
		assert.match(await page.locator('#switcherList [aria-selected="true"] small').textContent(), /second quarter/);
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => document.getElementById("switcher").hidden);
		await until(() => launched.length === 2);
		assert.deepEqual(launched[1], [f.old, f.past]);
		await page.waitForFunction(id => !sessions.some(s => s.id === id), f.id); // the page has heard that it closed
		// Each open starts on Sessions (so ⌘⇧O ⏎ still flips back); ⇧Tab from Sessions wraps to Text.
		await page.keyboard.press("Meta+Shift+KeyO");
		assert.equal(await tabs.getByRole("tab", { selected: true }).textContent(), "Sessions");
		assert.equal(await firstOption(), "New session…");
		await page.keyboard.press("Shift+Tab");
		assert.equal(await tabs.getByRole("tab", { selected: true }).textContent(), "Text");
		assert.deepEqual(errors, []);
	});
}
