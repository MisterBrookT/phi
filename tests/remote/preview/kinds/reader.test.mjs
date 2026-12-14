// @area relay/pins @speed commit
// brook 2026-12-04: "The in-app web viewer shows a blank page for sites that block frames (e.g. SSRN ...)." Then: "When a
// site blocks frames, the Mac fetches the page server-side and Phi shows a clean reader view: title, readable text, images,
// and a link to the PDF. Use a mature library for extraction ... For paper pages (SSRN, arXiv and similar), find the paper's
// PDF (citation_pdf_url meta tag, arXiv /abs->/pdf, SSRN's Delivery.cfm link ...) and open it straight in the PDF viewer.
// Safari only as the last fallback." "Links to a PDF (by URL or content-type) open in the PDF viewer directly."
// Tests: arXiv abs -> PDF, SSRN -> PDF or reader, blocked generic page -> reader, extraction failure -> Safari, normal page -> frame.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLink, setReaderNet, paperPdfFromUrl } from "../../../../plugins/remote/preview/kinds/reader.ts";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const para = "Central banks moved rates in step, and the paper measures how far each one followed the others over twenty years. ";
const article = (extra = "") => `<html><head><title>Rates in step</title><meta property="og:site_name" content="Econ Blog">${extra}</head><body><nav>Home About</nav><article><h1>Rates in step</h1><p class="byline">By Ada Lovelace</p>${`<p>${para.repeat(3)}</p>`.repeat(6)}<img src="/fig1.png" alt="Figure 1"><script>alert(1)</script><p onclick="x()">${para}<a href="/more">more</a> <a href="javascript:alert(1)">bad</a></p></article><footer>(c)</footer></body></html>`;

const dir = mkdtempSync(join(tmpdir(), "phi-reader-"));
function site(routes) {
	const seen = [];
	setReaderNet({ dir, lookup: async () => ["93.184.216.34"], fetcher: async (u, init) => {
		seen.push(u); const r = routes[u];
		if (!r) return new Response("nope", { status: 404, headers: { "content-type": "text/html" } });
		return typeof r === "function" ? r(init) : r();
	} });
	return seen;
}
const html = (body, h = {}) => () => new Response(body, { headers: { "content-type": "text/html; charset=utf-8", ...h } });
const pdf = () => new Response(PDF, { headers: { "content-type": "application/pdf" } });
test.after(() => { setReaderNet(); rmSync(dir, { recursive: true, force: true }); });

test("arXiv abs -> the PDF, straight from the URL", async () => {
	assert.equal(paperPdfFromUrl("https://arxiv.org/abs/2401.01234v2"), "https://arxiv.org/pdf/2401.01234v2");
	const seen = site({ "https://arxiv.org/pdf/2401.01234": pdf });
	const r = await readLink("https://arxiv.org/abs/2401.01234");
	assert.equal(r.view, "pdf"); assert.equal(r.pdfUrl, "https://arxiv.org/pdf/2401.01234");
	assert.deepEqual(seen, ["https://arxiv.org/pdf/2401.01234"], "the abs page itself is not even fetched");
});

test("SSRN (frames blocked) -> its Delivery.cfm PDF; the citation_pdf_url meta wins when present", async () => {
	const page = "https://papers.ssrn.com/sol3/papers.cfm?abstract_id=123", dl = "https://papers.ssrn.com/sol3/Delivery.cfm/123.pdf?abstractid=123";
	site({ [page]: html(article(`<base href="x">`).replace("<nav>", `<nav><a href="Delivery.cfm/123.pdf?abstractid=123">Download This Paper</a>`), { "x-frame-options": "SAMEORIGIN" }), [dl]: pdf });
	const r = await readLink(page);
	assert.equal(r.view, "pdf"); assert.equal(r.pdfUrl, dl);
	site({ "https://pub.test/paper/9": html(article(`<meta name="citation_pdf_url" content="https://pub.test/paper/9.pdf">`)), "https://pub.test/paper/9.pdf": pdf });
	assert.equal((await readLink("https://pub.test/paper/9")).pdfUrl, "https://pub.test/paper/9.pdf");
	// SSRN refusing the PDF to a robot: the reader view, with the PDF link kept.
	const page2 = page.replace("123", "124"), dl2 = dl.replaceAll("123", "124");
	site({ [page2]: html(article().replace("<nav>", `<nav><a href="Delivery.cfm/124.pdf?abstractid=124">Download This Paper</a>`), { "x-frame-options": "SAMEORIGIN" }), [dl2]: () => new Response("<html>captcha</html>", { headers: { "content-type": "text/html" } }), "https://papers.ssrn.com/fig1.png": () => new Response(PNG, { headers: { "content-type": "image/png" } }) });
	const r2 = await readLink(page2);
	assert.equal(r2.view, "reader"); assert.equal(r2.pdfUrl, dl2);
});

test("a PDF by content-type opens as a PDF", async () => {
	site({ "https://x.test/download?id=4": pdf });
	assert.equal((await readLink("https://x.test/download?id=4")).view, "pdf");
});

test("a blocked generic page -> reader: title, byline, text, inlined images, safe links, nothing that runs", async () => {
	site({ "https://blog.test/post": html(article(), { "content-security-policy": "frame-ancestors 'self'" }), "https://blog.test/fig1.png": () => new Response(PNG, { headers: { "content-type": "image/png" } }) });
	const r = await readLink("https://blog.test/post");
	assert.equal(r.view, "reader");
	assert.equal(r.title, "Rates in step"); assert.equal(r.site, "Econ Blog"); assert.match(r.byline, /Ada Lovelace/);
	assert.match(r.html, /Central banks moved rates/);
	assert.match(r.html, /<img[^>]+src="data:image\/png;base64,/, "images inlined by the Mac");
	assert.match(r.html, /<a [^>]*target="_blank"[^>]*href="https:\/\/blog\.test\/more"/);
	assert.doesNotMatch(r.html, /<script|onclick|javascript:|Home About/);
});

test("extraction failure -> Safari; a normal page -> the in-app frame; private hosts are never fetched", async () => {
	site({ "https://app.test/": html("<html><body><div id=root></div></body></html>", { "x-frame-options": "DENY" }) });
	const r = await readLink("https://app.test/");
	assert.equal(r.view, "safari"); assert.match(r.reason, /no readable article/);
	site({ "https://ok.test/": html(article()) });
	assert.deepEqual(await readLink("https://ok.test/"), { view: "frame", url: "https://ok.test/" });
	const seen = site({});
	setReaderNet({ dir, lookup: async () => ["127.0.0.1"], fetcher: async u => { seen.push(u); return new Response(""); } });
	assert.equal((await readLink("https://evil.test/")).view, "frame", "left to the phone's own browser");
	assert.deepEqual(seen, []);
});
