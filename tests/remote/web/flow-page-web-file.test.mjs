// @area ui-phone @speed pr
// brook 2026-12-12 (page plan step 2): "add the web and file tab kinds through the tab-kind slot. A link clicked in a
// terminal tab (OSC 8 or a plain URL) opens a web tab; ⌘-click opens it in the system browser. In a plain browser the page
// loads in an iframe when allowed; when the site forbids framing, the reader view with an 'Open in Safari' button. Mac
// localhost links go through the pin proxy. A path clicked in a terminal, or a file in the details panel's Files tab, opens a
// file tab using the existing previews."
// Rule: at 402, 1180 and 1920 on /v2/: a terminal link opens a web tab, a frame-blocking site shows the reader, a localhost
// link loads through /pin/<port>/, and a path opens a file tab for text, image and PDF.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser, ensureTab } from "../../helpers/browser.mjs";

// The reader and the frame check fetch the test's own loopback sites.
process.env.PHI_FRAME_CHECK_PRIVATE = "1";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "phi-webfile-")));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");

// Files to open: text, a 1x1 PNG, a one-page PDF.
const files = join(dir, "files"); mkdirSync(files);
writeFileSync(join(files, "notes.txt"), "hello from a text file\n");
writeFileSync(join(files, "dot.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
const pdf = (() => {
	const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>"];
	let out = "%PDF-1.4\n"; const at = [];
	objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
	const x = out.length;
	out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map(n => String(n).padStart(10, "0") + " 00000 n \n").join("");
	return out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
})();
writeFileSync(join(files, "paper.pdf"), pdf);
// PDF pages are drawn by poppler (pdfinfo, pdftoppm); a runner without it shows the page's error text instead.
const poppler = (() => { try { execFileSync("pdftoppm", ["-v"], { stdio: "ignore" }); return true; } catch { return false; } })();
// A short name for the folder, so the printed path fits one terminal line at 402 px.
const short = `/tmp/pwf${process.pid}`; rmSync(short, { force: true }); symlinkSync(files, short);
process.on("exit", () => rmSync(short, { force: true }));

// A site that forbids framing (on ::1, so it is not a Mac localhost link) and a dev page on localhost.
const para = "Central banks moved rates in step, and this paper measures how far each one followed the others. ";
const site = createServer((req, res) => {
	if (req.url.startsWith("/blocked")) { res.writeHead(200, { "content-type": "text/html", "x-frame-options": "DENY" }); return res.end(`<html><head><title>Rates in step</title></head><body><article><h1>Rates in step</h1><p>${para.repeat(8)}</p><p>${para.repeat(6)}</p></article></body></html>`); }
	res.writeHead(200, { "content-type": "text/html" }); res.end("<h1 id=ok>framed fine</h1>");
});
const dev = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<h1 id=dev>dev page ${req.url}</h1>`); });

const token = "w".repeat(32), browser = useBrowser();
let hub, base, sitePort, devPort;
test.before(async () => {
	await new Promise(r => site.listen(0, "::1", r)); sitePort = site.address().port;
	await new Promise(r => dev.listen(0, "127.0.0.1", r)); devPort = dev.address().port;
	hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`;
});
test.after(async () => {
	await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {});
	await hub.close(); site.close(); dev.close();
});

async function open(t, viewport) {
	const page = await newPage(t, { viewport }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { if (window === top) window.open = u => { (window.__opened ||= []).push(String(u)); return null; }; });
	await page.goto(`${base}/v2/#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
	await ensureTab(page);
	// The test's own terminal: wait until it is the shown tab and its stream is up, so a late restore or poll does not switch away mid-test.
	const id = await page.evaluate(async () => (await window.__newTab({ cwd: "/tmp" })).id);
	await page.waitForFunction(id => { const t = window.__tabs.get(id); return t?.el.classList.contains("on") && t.up && t.pos !== undefined; }, id, { timeout: 20000 });
	return { page, errors };
}
const activeTab = page => page.evaluate(() => { const t = [...window.__tabs.values()].find(x => x.el.classList.contains("on")); return t && { kind: t.kind, id: t.id }; });
const waitKind = (page, kind) => page.waitForFunction(k => [...window.__tabs.values()].some(x => x.kind === k && x.el.classList.contains("on")), kind, { timeout: 20000 });
/** Print a line in the active terminal and click on `needle` in it (the engine's own link handling). */
async function clickInTerm(page, line, needle, mods = {}) {
	// The tab's stream opens with a frame that may reset the screen: write only after it came, or the line is wiped.
	await page.waitForFunction(() => { const t = [...window.__tabs.values()].find(x => x.el.classList.contains("on")); return t?.up && t.pos !== undefined; }, null, { timeout: 20000 });
	// Write the line and wait until the engine has it; a late reset from the stream can wipe it on a slow runner, so write again.
	let drawn = false;
	for (let i = 0; i < 4 && !drawn; i++) {
		await page.evaluate(l => { const t = [...window.__tabs.values()].find(x => x.el.classList.contains("on")); t.t.write(l + "\r\n"); }, line);
		drawn = await page.waitForFunction(n => { const tab = [...window.__tabs.values()].find(x => x.el.classList.contains("on")), b = tab?.t.buffer.active; if (!b) return false; for (let y = b.length - 1; y >= 0; y--) if ((b.getLine(y)?.translateToString(true) ?? "").includes(n)) return true; return false; }, needle, { timeout: 5000 }).then(() => true, () => false);
	}
	assert.ok(drawn, `${needle} was drawn`);
	// Under load the shell's prompt can still be scrolling the screen, or a just-activated tab still resizing: wait for text and size to settle, then find the cell
	// and confirm the engine itself resolves a link there (its own click handler's math) before clicking.
	let x, y;
	for (let i = 0; i < 50 && x === undefined; i++) {
		const want = line.replace(/\x1b\]8;;[^\x1b]*\x1b\\/g, "");
		const at = await page.evaluate(async ([n, want, osc]) => {
			const tab = [...window.__tabs.values()].find(t => t.el.classList.contains("on")), t = tab.t, b = t.buffer.active;
			const snap = () => { let s = ""; for (let r = 0; r < b.length; r++) s += (b.getLine(r)?.translateToString(true) ?? "") + "\n"; const cv = tab.el.querySelector("canvas"); return s + (b.viewportY ?? 0) + " " + t.cols + "x" + t.rows + " " + (cv ? cv.width + "x" + cv.height : ""); };
			const before = snap(); await new Promise(r => setTimeout(r, 150)); if (snap() !== before) { window.__dbg = { moving: before.slice(-300), now: snap().slice(-300) }; return null; }
			let row = -1, col = -1;
			for (let r = b.length - 1; r >= 0; r--) { const c = (b.getLine(r)?.translateToString(true) ?? "").indexOf(n); if (c >= 0) { row = r; col = c + 1; break; } }
			if (row < 0) { window.__dbg = { missing: before.slice(-500) }; return null; }
			const c = tab.el.querySelector("canvas") ?? tab.el.querySelector(".xterm-screen"), box = c.getBoundingClientRect(), re = t.renderer;
			const cw = re?.charWidth ?? box.width / t.cols, ch = re?.charHeight ?? box.height / t.rows;
			// ghostty's buffer says viewportY 0; its click maps screen row r to scrollback + r - scrolled-up rows.
			const vr = t.wasmTerm ? row - t.wasmTerm.getScrollbackLength() + Math.floor(t.getViewportY?.() ?? 0) : row - b.viewportY;
			// The whole printed line must still be there (on CI the shell's own output can overwrite its tail) and the engine
			// must resolve a link there that covers the needle (an OSC 8 link's text is its URL, not the label); else settle and look again.
			if (!(b.getLine(row)?.translateToString(true) ?? "").includes(want)) return { redo: true };
			if (t.linkDetector) { const l = await t.linkDetector.getLinkAt(col, row); if (!l || !(osc || l.text.includes(n))) return null; }
			return { x: box.left + (col + 0.5) * cw, y: box.top + (vr + 0.5) * ch };
		}, [needle, want, line.includes("\x1b]8;;")]);
		if (at?.redo) await page.evaluate(l => { const t = [...window.__tabs.values()].find(x => x.el.classList.contains("on")); t.t.write(l + "\r\n"); }, line);
		else if (at) ({ x, y } = at);
	}
	assert.ok(x !== undefined, `${needle} is on screen as a link ` + JSON.stringify(await page.evaluate(() => window.__dbg)));
	await page.mouse.move(x, y);
	// ⌘-click: sent to the terminal as a click event with metaKey, since Chromium turns a modified mouse click into a
	// context menu (Ctrl on a Mac) or drops it on emulated touch layouts (Linux CI); the engine's own click handler still runs.
	if (mods.meta) return page.evaluate(([cx, cy]) => { const tab = [...window.__tabs.values()].find(t => t.el.classList.contains("on")), t = tab.t, c = tab.el.querySelector("canvas").getBoundingClientRect(); window.__metaAt = { kind: tab.kind, cx, cy, left: c.left, top: c.top, cw: t.renderer?.charWidth, ch: t.renderer?.charHeight, sb: t.wasmTerm?.getScrollbackLength(), vy: t.getViewportY?.() }; tab.el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: cx, clientY: cy, metaKey: true })); }, [x, y]);
	await page.keyboard.down("Shift"); await page.keyboard.up("Shift");
	await page.mouse.click(x, y);
}

for (const [device, viewport] of [["iphone", { width: 402, height: 874 }], ["ipad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${device}: the web and file kinds come through the slot`, async t => {
		const { page, errors } = await open(t, viewport);
		assert.deepEqual(await page.evaluate(() => [...tabKinds.keys()].sort()), ["chat", "file", "health", "terminal", "web"]);
		assert.deepEqual(errors, []);
	});

	test(`${device}: a localhost link clicked in a terminal opens a web tab through the pin proxy; ⌘-click goes to the browser`, async t => {
		const { page, errors } = await open(t, viewport);
		await waitKind(page, "terminal");
		const url = `http://localhost:${devPort}/runs`;
		await clickInTerm(page, `see ${url} now`, "localhost");
		await waitKind(page, "web");
		const src = await page.getAttribute(".term.kind-web.on iframe", "src");
		assert.equal(src, `/pin/${devPort}/runs`, "a Mac localhost page loads through /pin/<port>/");
		await page.frameLocator(".term.kind-web.on iframe").locator("#dev").waitFor({ timeout: 20000 });
		assert.match(await page.frameLocator(".term.kind-web.on iframe").locator("#dev").textContent(), /dev page \/runs/);
		// ⌘-click: the system browser, no new tab.
		const tabsBefore = await page.evaluate(() => window.__tabs.size);
		const term = [...(await page.evaluate(() => [...window.__tabs.values()].filter(x => x.kind === "terminal").map(x => x.id)))][0];
		await page.evaluate(id => activate(id), term);
		await clickInTerm(page, `docs https://ok.test/page here`, "ok.test", { meta: true });
		await page.waitForFunction(() => (window.__opened || []).includes("https://ok.test/page"), null, { timeout: 5000 }).catch(async () => assert.fail("⌘-click opened nothing: " + await page.evaluate(() => JSON.stringify({ opened: window.__opened, at: window.__metaAt }))));
		assert.equal(await page.evaluate(() => window.__tabs.size), tabsBefore);
		await page.reload();
		await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
		await ensureTab(page);
		assert.ok(await page.evaluate(() => [...window.__tabs.values()].some(x => x.kind === "web")), "web tabs are saved with the layout");
		assert.deepEqual(errors, []);
	});

	test(`${device}: an OSC 8 link to a site that forbids framing shows the reader with Open in Safari`, async t => {
		const { page, errors } = await open(t, viewport);
		await waitKind(page, "terminal");
		const url = `http://[::1]:${sitePort}/blocked`;
		await clickInTerm(page, `\x1b]8;;${url}\x1b\\the article\x1b]8;;\x1b\\`, "the article");
		await waitKind(page, "web");
		await page.locator(".term.kind-web.on article.reader").waitFor({ timeout: 20000 });
		assert.equal(await page.locator(".term.kind-web.on iframe").count(), 0, "no blank frame");
		assert.equal(await page.textContent(".term.kind-web.on .reader h1"), "Rates in step");
		assert.match(await page.textContent(".term.kind-web.on .reader-body"), /Central banks moved rates/);
		await page.click(".term.kind-web.on button.open-out");
		assert.ok((await page.evaluate(() => window.__opened || [])).includes(url), "Open in Safari opens the page in the browser");
		const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth > innerWidth }));
		assert.equal(m.over, false);
		// A site that allows framing loads in the frame.
		await page.evaluate(u => window.__openWeb(u), `http://[::1]:${sitePort}/fine`);
		await page.frameLocator(".term.kind-web.on iframe").locator("#ok").waitFor({ timeout: 20000 });
		assert.deepEqual(errors, []);
	});

	test(`${device}: paths open file tabs (text, image, PDF) from a terminal and the Files tab`, async t => {
		const { page, errors } = await open(t, viewport);
		await waitKind(page, "terminal");
		await clickInTerm(page, `wrote ${short}/notes.txt`, "notes.txt");
		await waitKind(page, "file");
		await page.locator(".term.kind-file.on pre code").waitFor({ timeout: 20000 });
		assert.match(await page.textContent(".term.kind-file.on pre code"), /hello from a text file/);
		await page.evaluate(p => window.__openPath(p), join(files, "dot.png"));
		await page.waitForFunction(() => { const i = document.querySelector(".term.kind-file.on img.pv-image"); return i && i.naturalWidth === 1; }, null, { timeout: 20000 });
		await page.evaluate(p => window.__openPath(p), join(files, "paper.pdf"));
		await page.waitForFunction(ok => { const f = document.querySelector(".term.kind-file.on .document-page"), i = f?.querySelector("img"); if (ok) return i && i.naturalWidth > 0; const n = document.querySelector(".term.kind-file.on .pv-note"); return (f && f.textContent.length > 0) || (n && n.textContent && n.textContent !== "Loading…"); }, poppler, { timeout: 30000 });
		// The details panel's Files tab: a file row opens a file tab.
		const term = await page.evaluate(() => [...window.__tabs.values()].find(x => x.kind === "terminal").id);
		await page.evaluate(id => activate(id), term);
		await page.waitForFunction(id => window.__tabs.get(id)?.el.classList.contains("on"), term, { timeout: 20000 });
		await page.evaluate(([id, d]) => sendInput(window.__tabs.get(id), "cd " + d + "\r"), [term, files]);
		// Wait for the shell to be in the folder: the Files tab lists notes.txt; click it in the same step, as a refresh redraws the rows (a fixed pause raced a slow CI runner).
		// A promise is truthy, so waitForFunction cannot await the refresh: poll here instead.
		let clicked = false;
		for (const end = Date.now() + 20000; !clicked && Date.now() < end; await page.waitForTimeout(clicked ? 0 : 500))
			clicked = await page.evaluate(async () => { detailsView = "files"; await detailsRefresh(); const r = [...document.querySelectorAll("#dbody .frow")].find(r => r.textContent.includes("notes.txt")); r?.click(); return !!r; });
		assert.ok(clicked, "the Files tab lists notes.txt");
		await waitKind(page, "file");
		assert.match(await page.evaluate(() => [...window.__tabs.values()].find(x => x.el.classList.contains("on")).path), /notes\.txt$/);
		assert.deepEqual(errors, []);
	});
}

test("a path that is not a file opens nothing", async t => {
	const { page } = await open(t, { width: 1180, height: 820 });
	await waitKind(page, "terminal");
	const before = await page.evaluate(() => window.__tabs.size);
	assert.equal(await page.evaluate(p => window.__openPath(p), join(files, "missing.txt")), false);
	assert.equal(await page.evaluate(() => window.__tabs.size), before);
	assert.equal((await activeTab(page)).kind, "terminal");
});
