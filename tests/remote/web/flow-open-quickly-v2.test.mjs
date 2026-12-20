// @area ui-phone @speed pr
// @passes-on-base a wait added after the scope keys (CI flake); the rule is unchanged
// brook 2026-12-19 (v2 audit round 2, tools decision): "Quick open scopes (#86) in v2's Open quickly: add Files, Folders,
// Conversations, Text using the hub's existing open-quickly routes and the same client code as the switcher (shared
// parts in one module both pages load); no second copy."
// Rule: on the new page Open quickly (⌘⇧O / ⌘P, keymap id openQuickly) shows a tab row Tabs, Files, Folders,
// Conversations, Text; Tab / ⇧Tab cycles it and each open starts on Tabs. Files and Folders list the front terminal tab's
// folder (GET /api/open/folder/<folder>, the Files panel's path rules); a file opens as a file tab. Conversations lists live
// and saved sessions (a saved one resumes, POST /api/resume); Text searches what was said (POST /api/open/text). The
// scopes come from core/js/16b-open-quickly.ts, the switcher's own code. One case per layout (402, 1180, 1920).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { newPage, useBrowser, ensureTab } from "../../helpers/browser.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "phi-oq2-"))), home = join(dir, "home"), proj = join(home, "proj");
process.env.STATE_EVENTS = join(dir, "events");
for (const d of ["src/app", "docs/guides", "node_modules/left-pad"]) mkdirSync(join(proj, d), { recursive: true });
writeFileSync(join(proj, "src/app/main.ts"), "x"); writeFileSync(join(proj, "docs/guides/setup.md"), "# setup guide\n");
const old = join(home, "old"), sdir = join(dir, "sessions", "--old--"); mkdirSync(old); mkdirSync(sdir, { recursive: true });
const past = join(sdir, "2026-12-01T00-00-00-000Z_past1.jsonl");
writeFileSync(past, [{ type: "session", id: "past1", cwd: old }, { type: "session_info", name: "budget review" }, { type: "message", message: { role: "user", content: "check the zebracorn budget" } }].map(e => JSON.stringify(e)).join("\n") + "\n");
const historyDb = join(dir, "history.db"), db = new DatabaseSync(historyDb);
db.exec(`CREATE TABLE files(path TEXT PRIMARY KEY, offset INTEGER, ino INTEGER, session TEXT, name TEXT);
	CREATE TABLE docs(rowid INTEGER PRIMARY KEY, file TEXT, entry TEXT, at TEXT, role TEXT, text TEXT);
	CREATE VIRTUAL TABLE fts USING fts5(text, content='docs', content_rowid='rowid', tokenize='trigram');`);
db.prepare("INSERT INTO files VALUES (?,?,?,?,?)").run(past, 0, 0, "past1", "budget review");
const said = "We moved the zebracorn budget to the second quarter after the review.";
db.prepare("INSERT INTO fts(rowid, text) VALUES (?,?)").run(db.prepare("INSERT INTO docs(file, entry, at, role, text) VALUES (?,?,?,?,?)").run(past, "e1", "2026-12-01T00:01:00.000Z", "assistant", said).lastInsertRowid, said);
db.close();

const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { openQuicklyHub, openQuicklyRelayAllowed } = await import("../../../plugins/remote/hub/open-quickly.ts");
const token = "q".repeat(32), auth = { authorization: `Bearer ${token}` }, browser = useBrowser(), launched = [];
let hub, base;
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], home, sessionsDir: join(dir, "sessions"), launch: async (d, s) => { launched.push([d, s]); },
		plugins: [openQuicklyHub({ home, historyDb })], termSocket: join(dir, "term.sock") });
	base = `http://127.0.0.1:${hub.port}`;
});
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: auth }).catch(() => {}); await hub.close(); });

test("hub: a folder's files by path, under home only; relay allows it", async () => {
	const t = await (await fetch(`${base}/api/open/folder/${encodeURIComponent(proj)}`, { headers: auth })).json();
	assert.deepEqual(t.entries.map(e => e.rel).sort(), ["docs", "docs/guides", "docs/guides/setup.md", "src", "src/app", "src/app/main.ts"]);
	assert.deepEqual((await (await fetch(`${base}/api/open/folder/${encodeURIComponent("/etc")}`, { headers: auth })).json()).entries, [], "outside home: nothing");
	assert.ok(openQuicklyRelayAllowed(`/api/open/folder/${encodeURIComponent(proj)}`, "GET"));
});

// The palette's rows, in its shadow DOM: [section, title].
const rows = page => page.evaluate(() => [...document.querySelector("ninja-keys").shadowRoot.querySelectorAll("ninja-action")].map(a => [a.action.section, a.action.title]));
// Open it and wait until keys reach it: it is visible a frame before its search box has the focus (CI flake 12-19).
const openQ = async page => { await page.evaluate(() => keyRun.openQuickly()); await page.waitForFunction(() => paletteOpenNow() && document.activeElement?.tagName === "NINJA-KEYS", null, { timeout: 5000 }); };
const scopes = page => page.evaluate(() => [...document.querySelectorAll("ninja-keys .palette-scopes [data-scope]")].map(b => (b.getAttribute("aria-selected") === "true" ? "*" : "") + b.textContent));
const until = async (page, f, what) => { const end = Date.now() + 15000; while (Date.now() < end) { const r = await rows(page); if (f(r)) return r; await page.waitForTimeout(100); } assert.fail(`${what}: ${JSON.stringify(await rows(page))}`); };

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${layout} ${viewport.width}: Open quickly has Tabs, Files, Folders, Conversations, Text`, { timeout: 120000 }, async t => {
		const page = await newPage(t, { viewport, hasTouch: viewport.width < 1400 }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}/v2/#token=${token}`);
		await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 30000 });
		await ensureTab(page);
		await page.evaluate(p => window.__newTab({ cwd: p }), proj);
		await page.waitForFunction(p => sideItems.find(x => x.id === active)?.cwd === p, proj, { timeout: 15000 });
		await openQ(page);
		assert.deepEqual(await scopes(page), ["*Tabs", "Files", "Folders", "Conversations", "Text"]);
		const fits = await page.evaluate(() => { const r = document.querySelector("ninja-keys .palette-scopes").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; });
		assert.ok(fits, "the tab row fits");
		// Files: Tab; the front tab's folder; fuzzy; Enter opens a file tab.
		await page.keyboard.press("Tab");
		await page.waitForFunction(() => document.querySelector("ninja-keys .palette-scopes [data-scope][aria-selected=true]")?.textContent === "Files", null, { timeout: 5000 });
		assert.deepEqual((await scopes(page))[1], "*Files");
		await page.keyboard.type("setup");
		await until(page, r => r[0]?.[1].startsWith("setup.md"), "setup.md first");
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => tabs.get(active)?.kind === "file" && /setup\.md$/.test(tabs.get(active).path), null, { timeout: 15000 });
		// Folders: folders only.
		await openQ(page);
		assert.deepEqual((await scopes(page))[0], "*Tabs", "each open starts on Tabs");
		await page.locator('ninja-keys .palette-scopes [data-scope="folders"]').click();
		await page.keyboard.type("guides");
		const f = await until(page, r => r[0]?.[1].startsWith("guides"), "guides");
		assert.ok(f.every(([, t]) => !/main\.ts|setup\.md/.test(t)), "folders only");
		// Conversations: the saved one resumes in its own folder (⇧Tab from Text wraps back).
		await page.keyboard.press("Escape");
		await openQ(page);
		await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Shift+Tab");
		// The scope row redraws after the key: wait for it, not a fixed read (CI flake 12-19, #113).
		await page.waitForFunction(() => document.querySelector("ninja-keys .palette-scopes [data-scope][aria-selected=true]")?.textContent === "Conversations", null, { timeout: 5000 });
		assert.deepEqual((await scopes(page))[3], "*Conversations");
		await page.keyboard.type("budget");
		await until(page, r => r[0]?.[1].startsWith("budget review"), "budget review");
		const l0 = launched.length;
		await page.keyboard.press("Enter");
		const end = Date.now() + 10000; while (launched.length === l0 && Date.now() < end) await page.waitForTimeout(50);
		assert.deepEqual(launched.at(-1), [old, past], "resumed in its own folder");
		// Text: what was said; the snippet shows where.
		await openQ(page);
		await page.locator('ninja-keys .palette-scopes [data-scope="text"]').click();
		await page.keyboard.type("second quarter");
		const tx = await until(page, r => /budget review/.test(r[0]?.[1] || ""), "text hit");
		assert.match(tx[0][1], /second quarter/);
		if (process.env.PHI_SHOTS_DIR) await page.screenshot({ path: join(process.env.PHI_SHOTS_DIR, `quickopen-v2-${viewport.width}.png`) });
		await page.keyboard.press("Escape");
		assert.deepEqual(errors, []);
	});
}
