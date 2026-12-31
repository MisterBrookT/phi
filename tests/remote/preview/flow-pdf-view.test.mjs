// @area relay/pins @speed pr
// brook 2027-01-01 ("learn from T3 Code"): a PDF's whole file comes to the device once and pdf.js draws it there. Rules, through the
// local relay, at iPhone, iPad and monitor width:
// - only the pages near the screen are drawn, at most 8 million pixels each; a page that goes far away gives its memory back;
// - text can be selected, a link in the PDF goes to its page, a web link opens like every link in phi; zoomed in, a page is drawn again, sharper;
// - the same file opened again asks the Mac for its version only; a hidden tab holds no drawn page;
// - Chinese text without its fonts in the file is drawn: its table comes from the Mac;
// - a file pdf.js cannot read leaves the Mac's pictures; so does a drawing script that does not load, and nothing waits forever;
// - pieces of two versions are never put together, and a new version's bytes are never kept as the old one's;
// - it is drawn under the relay's own security rules, by a real worker, with nothing blocked;
// - "Download original" counts up while the file comes;
// - on a turned page the words to select lie over the drawn ones.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rig } from "./rig.mjs";

/** A PDF of n pages: Chinese text without its font, on page 1 a link to page `to` and a web link. */
function pdf(n, to = n, rotate = 0) {
	const objs = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Count ${n}/Kids[${Array.from({ length: n }, (_, i) => `${6 + i * 2} 0 R`).join(" ")}]>>`,
		"<</Type/Font/Subtype/Type0/BaseFont/STSong-Light/Encoding/UniGB-UCS2-H/DescendantFonts[4 0 R]>>",
		"<</Type/Font/Subtype/CIDFontType0/BaseFont/STSong-Light/CIDSystemInfo<</Registry(Adobe)/Ordering(GB1)/Supplement 4>>/DW 1000/FontDescriptor 5 0 R>>",
		"<</Type/FontDescriptor/FontName/STSong-Light/Flags 6/FontBBox[-25 -254 1000 880]/ItalicAngle 0/Ascent 880/Descent -120/CapHeight 880/StemV 93>>"];
	for (let i = 0; i < n; i++) {
		const text = rotate ? "BT /L 40 Tf 60 700 Td (Turned page) Tj ET" : "BT /F 40 Tf 60 700 Td <4E2D65876D4B8BD5> Tj ET BT /L 40 Tf 60 300 Td (Latin) Tj ET";
		const link = (y, a) => `<</Type/Annot/Subtype/Link/Rect[60 ${y} 260 ${y + 40}]/Border[0 0 0]${a}>>`;
		objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Rotate ${rotate}/Resources<</Font<</F 3 0 R/L<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>/Contents ${7 + i * 2} 0 R${i ? "" : `/Annots[${link(600, `/Dest[${6 + (to - 1) * 2} 0 R/Fit]`)}${link(500, "/A<</S/URI/URI(https://example.com/a)>>")}]`}>>`, `<</Length ${text.length}>>stream\n${text}\nendstream`);
	}
	let out = "%PDF-1.4\n"; const at = [];
	objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
	return `${out}xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${out.length}\n%%EOF`;
}
const drawn = page => page.evaluate(() => [...document.querySelectorAll("#fileBody .document-page")].flatMap((f, i) => f.querySelector("canvas") ? [i + 1] : []));
const waitDrawn = (page, n) => page.waitForFunction(n => fileFront?.el.querySelectorAll(".document-page")[n - 1]?.querySelector("canvas")?.width > 0, n, { timeout: 30000 });
const openPdf = (page, path) => page.evaluate(p => void openFile(p), path);

for (const W of [402, 1180, 1920]) test(`${W}px: a PDF is drawn on the device: near pages only, text, links, zoom`, { timeout: 120000 }, async t => {
	const { dir, open } = await rig(t, { prepare: d => writeFileSync(join(d, "zh.pdf"), pdf(30, 20)) });
	const page = await open(W), errors = []; page.on("pageerror", e => errors.push(e.message));
	await openPdf(page, join(dir, "zh.pdf")); await waitDrawn(page, 1);
	assert.equal(await page.locator("#filePage").innerText(), "1 / 30");
	await page.waitForFunction(() => document.querySelector("#fileBody .document-page .pdf-text span")?.textContent === "中文测试");
	// Ink in the upper half (Chinese, its font not in the file) and the lower half (Latin, its font comes with phi). CI's Linux has no Chinese font to draw with.
	const ink = await page.evaluate(() => { const c = document.querySelector("#fileBody canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, n = [0, 0]; for (let i = 0; i < d.length; i += 4) if (d[i] < 100) n[i < d.length / 2 ? 0 : 1]++; return n; });
	assert.ok(ink[1] > 200, `the Latin text is drawn: ${ink}`); if (process.platform === "darwin") assert.ok(ink[0] > 300, `the Chinese text is drawn: ${ink}`);
	// The words to select lie over the drawn ones: 60 of 595 from the left.
	const at = await page.evaluate(() => { const f = document.querySelector("#fileBody .pdf-page").getBoundingClientRect(), s = document.querySelector("#fileBody .pdf-text span"), r = s.getBoundingClientRect(); getSelection().selectAllChildren(s); return { x: (r.left - f.left) / f.width, w: r.width / f.width, text: getSelection().toString() }; });
	assert.equal(at.text, "中文测试"); assert.ok(Math.abs(at.x - 60 / 595) < .01 && Math.abs(at.w - 160 / 595) < .02, JSON.stringify(at));
	assert.equal(await page.locator('#fileBody a[href="https://example.com/a"]').getAttribute("target"), "_blank");
	await page.locator('#fileBody a[href="#"]').click(); await waitDrawn(page, 20);
	await page.waitForFunction(() => document.getElementById("filePage").textContent.startsWith("20 "));
	await page.waitForFunction(() => !document.querySelectorAll("#fileBody .document-page")[0].querySelector("canvas"));
	assert.ok((await drawn(page)).length <= 12, "only near pages are drawn");
	const before = await page.evaluate(() => document.querySelectorAll("#fileBody .document-page")[19].querySelector("canvas").width);
	await page.evaluate(() => { const r = document.getElementById("fileScroll").getBoundingClientRect(); docZoom(fileFront, 5, r.left + 50, r.top + 50); });
	await page.waitForFunction(b => [...document.querySelectorAll("#fileBody canvas")].some(c => c.width > b * 1.5), before);
	assert.ok(await page.evaluate(() => [...document.querySelectorAll("#fileBody canvas")].every(c => c.width * c.height <= 8.1e6)), "a page has at most 8 million pixels");
	assert.deepEqual(errors, []);
});

test("opened again it comes from the device; a hidden tab holds no drawn page", { timeout: 120000 }, async t => {
	const { dir, open, log } = await rig(t, { prepare: d => { writeFileSync(join(d, "a.pdf"), pdf(3)); writeFileSync(join(d, "b.pdf"), pdf(2)); } });
	const page = await open(1180);
	await openPdf(page, join(dir, "a.pdf")); await waitDrawn(page, 1); await page.evaluate(() => $("keepFile").click());
	await openPdf(page, join(dir, "b.pdf")); await waitDrawn(page, 1);
	assert.equal(await page.evaluate(() => [...fileDocs.values()].find(d => d.id.endsWith("/a.pdf")).el.querySelectorAll("canvas").length), 0);
	await openPdf(page, join(dir, "a.pdf")); await waitDrawn(page, 1);
	await page.evaluate(() => closeFile()); log.length = 0;
	await openPdf(page, join(dir, "a.pdf")); await waitDrawn(page, 1);
	assert.deepEqual([...new Set(log.map(l => l.what))], ["info"]);
	// Changed on the Mac: the new version is shown.
	writeFileSync(join(dir, "a.pdf"), pdf(5)); await page.waitForFunction(() => document.getElementById("filePage").textContent === "1 / 5", null, { timeout: 30000 }); await waitDrawn(page, 1);
});

test("a file saved again while it loads: only the new version is shown, and kept", { timeout: 120000 }, async t => {
	const big = n => pdf(n).replace("%PDF-1.4\n", `%PDF-1.4\n%${"x".repeat(5 * 1048576)}\n`), file = d => join(d, "big.pdf");
	const { dir, open, log, proxy } = await rig(t, { prepare: d => writeFileSync(file(d), big(3)) });
	const page = await open(1180); proxy.slow = 400;
	await openPdf(page, file(dir));
	while (log.filter(l => l.what === "bytes").length < 2) await page.waitForTimeout(20);
	writeFileSync(file(dir), big(4)); proxy.slow = 0;
	await page.waitForFunction(() => document.getElementById("filePage").textContent === "1 / 4", null, { timeout: 30000 }); await waitDrawn(page, 1);
	await page.evaluate(() => closeFile()); await openPdf(page, file(dir)); await waitDrawn(page, 1);
	assert.equal(await page.locator("#filePage").innerText(), "1 / 4");
});

for (const turn of [90, 180, 270]) test(`a page turned by ${turn}: the words to select lie over the drawn ones`, { timeout: 60000 }, async t => {
	const { dir, open } = await rig(t, { prepare: d => writeFileSync(join(d, "t.pdf"), pdf(1, 1, turn)) });
	const page = await open(1180); await openPdf(page, join(dir, "t.pdf")); await waitDrawn(page, 1); await page.waitForSelector("#fileBody .pdf-text span");
	const [ink, words] = await page.evaluate(() => {
		const c = document.querySelector("#fileBody canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, b = c.getBoundingClientRect(), r = document.querySelector("#fileBody .pdf-text span").getBoundingClientRect();
		let x = 1e9, y = 1e9, X = 0, Y = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100) { const p = i / 4, u = p % c.width, v = Math.floor(p / c.width); x = Math.min(x, u); X = Math.max(X, u); y = Math.min(y, v); Y = Math.max(Y, v); }
		return [[(x + X) / 2 / c.width, (y + Y) / 2 / c.height], [(r.left + r.width / 2 - b.left) / b.width, (r.top + r.height / 2 - b.top) / b.height]];
	});
	assert.ok(Math.abs(ink[0] - words[0]) < .03 && Math.abs(ink[1] - words[1]) < .03, JSON.stringify({ ink, words }));
});

for (const [what, script, bytes] of [["a PDF pdf.js cannot read", "", "%PDF-1.4\nnothing"], ["a page script that does not load", "**/term/pdf-*", ""], ["a drawing script that does not load", "**/term/pdf.worker*", ""]]) test(`${what}: the Mac's pictures`, { timeout: 120000 }, async t => {
	// Stand-ins for poppler, which CI's machine does not have.
	const bin = mkdtempSync(join(tmpdir(), "phi-poppler-")), path = process.env.PATH;
	writeFileSync(join(bin, "pdfinfo"), "#!/bin/sh\necho 'Pages: 3'\necho 'Page size: 595 x 842 pts'\n", { mode: 0o755 });
	writeFileSync(join(bin, "pdftoppm"), "#!/bin/sh\nfor last; do :; done\nprintf '\\377\\330\\377\\331' > \"$last.jpg\"\n", { mode: 0o755 });
	process.env.PATH = `${bin}:${path}`; t.after(() => { process.env.PATH = path; rmSync(bin, { recursive: true, force: true }); });
	const { dir, open } = await rig(t, { prepare: d => writeFileSync(join(d, "a.pdf"), bytes || pdf(3)) });
	const page = await open(1180); if (script) await page.route(script, r => r.abort());
	await openPdf(page, join(dir, "a.pdf"));
	await page.waitForFunction(() => document.querySelectorAll("#fileBody .document-page img").length === 3, null, { timeout: 30000 });
	assert.equal(await page.locator("#fileBody canvas").count(), 0);
});

test("drawn under the relay's own security rules, by a real worker", { timeout: 60000 }, async t => {
	const { dir, open } = await rig(t, { csp: true, prepare: d => writeFileSync(join(d, "a.pdf"), pdf(3)) });
	const page = await open(1180), rules = await page.evaluate(async () => (await fetch("/")).headers.get("content-security-policy"));
	assert.match(rules, /script-src 'nonce-/);
	await page.evaluate(() => { window.blocked = []; addEventListener("securitypolicyviolation", e => blocked.push(`${e.violatedDirective} ${e.blockedURI}`)); });
	const worker = page.waitForEvent("worker");
	await openPdf(page, join(dir, "a.pdf")); assert.match((await worker).url(), /pdf\.worker/); await waitDrawn(page, 1);
	assert.deepEqual(await page.evaluate(() => blocked), []);
});

test("Download original counts up while the file comes", { timeout: 60000 }, async t => {
	const { dir, open, proxy } = await rig(t, { prepare: d => writeFileSync(join(d, "a.bin"), Buffer.alloc(5 * 1048576, 1)) });
	const page = await open(1180); await openPdf(page, join(dir, "a.bin")); await page.waitForFunction(() => fileFront?.info); proxy.slow = 150;
	const seen = await page.evaluate(async () => { const b = document.getElementById("shareFile"), seen = []; saveFile = async f => { seen.push(f.size); }; new MutationObserver(() => seen.push(b.textContent)).observe(b, { childList: true, characterData: true, subtree: true }); await b.onclick(); await new Promise(r => setTimeout(r)); return seen; });
	const steps = seen.filter(s => /^Downloading \d+%$/.test(s)).map(s => parseInt(s.slice(12)));
	assert.ok(steps.length > 1 && steps.at(-1) === 100 && steps.every((n, i) => !i || n >= steps[i - 1]), JSON.stringify(seen)); assert.ok(seen.includes(5 * 1048576));
});
