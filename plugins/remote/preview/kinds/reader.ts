// Web links the pane cannot frame (brook 12-04): "When a site blocks frames, the Mac fetches the page server-side and Phi
// shows a clean reader view: title, readable text, images, and a link to the PDF." "For paper pages (SSRN, arXiv and
// similar), find the paper's PDF ... and open it straight in the PDF viewer. Safari only as the last fallback."
// Extraction is Mozilla Readability (Firefox Reader View) on a linkedom DOM; the output is allowlisted again here and every
// image is fetched by the Mac and inlined (the phone page only loads data: images), shrunk by sips to fit one relay frame.
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frameAllowed, publicFetch, type Lookup } from "../remote-frame.ts";
import { run} from "../shared.ts";

let net: { fetcher: typeof fetch; lookup?: Lookup; dir?: string } = { fetcher: fetch };
/** @public tests swap the network (hermetic) and the PDF folder. */
export const setReaderNet = (n?: { fetcher: typeof fetch; lookup?: Lookup; dir?: string }) => { net = n ?? { fetcher: fetch }; };

const pdfDirOf = () => net.dir ?? join(tmpdir(), "phi-web-pdf");
const pdfLimit = 20 * 1024 * 1024, htmlLimit = 5 * 1024 * 1024, imageBudget = 1_100_000, imageMax = 16;
const isPdf = (ct: string | null, buf?: Uint8Array) => /application\/pdf/i.test(ct ?? "") || (!!buf && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46);

/** The PDF of a paper link we can name from the URL alone (arXiv abs -> pdf). */
export function paperPdfFromUrl(url: string): string | undefined {
	let u: URL; try { u = new URL(url); } catch { return undefined; }
	const m = /(^|\.)arxiv\.org$/i.test(u.hostname) && u.pathname.match(/^\/(?:abs|html)\/(.+?)(?:\.pdf)?\/?$/);
	return m ? `https://arxiv.org/pdf/${m[1]}` : undefined;
}

/** The PDF a paper page points at: citation_pdf_url (Google Scholar meta, most publishers and SSRN), SSRN's Delivery.cfm, a "Download PDF" link. */
function paperPdfFromPage(doc: Document, base: string): string | undefined {
	const abs = (h: string | null | undefined) => { if (!h) return undefined; try { const u = new URL(h, base); return /^https?:$/.test(u.protocol) ? u.href : undefined; } catch { return undefined; } };
	const meta = doc.querySelector('meta[name="citation_pdf_url"], meta[property="citation_pdf_url"]')?.getAttribute("content");
	if (abs(meta)) return abs(meta);
	const links = [...doc.querySelectorAll("a[href]")] as HTMLAnchorElement[];
	const ssrn = links.find(a => /Delivery\.cfm/i.test(a.getAttribute("href") ?? ""));
	if (ssrn) return abs(ssrn.getAttribute("href"));
	const dl = links.find(a => /\.pdf(\?|#|$)/i.test(a.getAttribute("href") ?? "") && /pdf|download|full text/i.test(a.textContent ?? ""));
	return abs(dl?.getAttribute("href"));
}

/** Download a PDF once per URL into the temp dir; undefined when it is not a PDF or too big. */
async function fetchPdf(url: string, referer?: string): Promise<string | undefined> {
	const pdfDir = pdfDirOf(), file = join(pdfDir, createHash("sha1").update(url).digest("hex") + ".pdf");
	if (await stat(file).then(s => s.size > 0, () => false)) return file;
	const r = await publicFetch(url, net.fetcher, AbortSignal.timeout(30_000), net.lookup, referer ? { referer } : undefined).catch(() => "bad" as const);
	if (typeof r === "string" || !r.ok) return undefined;
	if (Number(r.headers.get("content-length") ?? 0) > pdfLimit) { void r.body?.cancel().catch(() => {}); return undefined; }
	const buf = new Uint8Array(await r.arrayBuffer());
	if (buf.length > pdfLimit || !isPdf(r.headers.get("content-type"), buf) || buf[0] !== 0x25) return undefined;
	await mkdir(pdfDir, { recursive: true });
	await writeFile(file, buf);
	return file;
}

const keep = new Set("p br b strong i em u s h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tfoot tr td th blockquote pre code sub sup hr figure figcaption img a div span section article dl dt dd caption".split(" "));
const absHttp = (h: string | null, base: string) => { try { const u = new URL(h ?? "", base); return /^https?:$/.test(u.protocol) ? u.href : ""; } catch { return ""; } };
const allowedAttr = (tag: string, n: string) => tag === "a" && n === "href" || tag === "img" && (n === "src" || n === "alt") || (tag === "td" || tag === "th") && (n === "colspan" || n === "rowspan");
const dropped = /^(script|style|iframe|object|embed|form|input|button|svg|math|noscript|template|video|audio|canvas)$/;
/** Allowlist Readability's output: known tags, http(s) links, inlined images only; nothing that runs or loads. */
function clean(root: Element, base: string) {
	for (const el of [...root.querySelectorAll("*")]) {
		const tag = el.tagName.toLowerCase();
		if (!keep.has(tag)) { if (dropped.test(tag)) el.remove(); else el.replaceWith(...el.childNodes); continue; }
		for (const a of [...el.attributes]) if (!allowedAttr(tag, a.name.toLowerCase())) el.removeAttribute(a.name);
		if (tag !== "a") continue;
		const u = absHttp(el.getAttribute("href"), base);
		if (u) { el.setAttribute("href", u); el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener"); } else el.removeAttribute("href");
	}
}

/** One image as a data: URL (shrunk to a 1400 px JPEG when large), or undefined. */
async function imageData(src: string, base: string): Promise<string | undefined> {
	const r = await publicFetch(src, net.fetcher, AbortSignal.timeout(8000), net.lookup, { referer: base });
	if (typeof r === "string") return undefined;
	const type0 = (r.headers.get("content-type") ?? "").split(";")[0];
	if (!r.ok || !/^image\//.test(type0) || /svg/.test(type0)) { void r.body?.cancel().catch(() => {}); return undefined; }
	let buf = Buffer.from(await r.arrayBuffer()), type = type0;
	if (buf.length > 160_000) { const s = await shrink(buf).catch(() => undefined); if (s) { buf = s; type = "image/jpeg"; } }
	return `data:${type};base64,${buf.toString("base64")}`;
}
/** Fetch each image on the Mac and inline it; past the budget (one relay frame) an image is left out. */
async function inlineImages(root: Element, base: string) {
	let left = imageBudget, n = 0;
	for (const img of [...root.querySelectorAll("img")]) {
		const src = absHttp(img.getAttribute("src"), base);
		const data = src && n < imageMax && left > 20_000 ? await imageData(src, base).catch(() => undefined) : undefined;
		if (!data || data.length > left) { img.remove(); continue; }
		left -= data.length; n++;
		img.setAttribute("src", data);
	}
}
async function shrink(buf: Buffer): Promise<Buffer> {
	const dir = join(tmpdir(), "phi-reader-img-" + createHash("sha1").update(buf).digest("hex").slice(0, 12));
	await mkdir(dir, { recursive: true });
	try {
		await writeFile(join(dir, "in"), buf);
		await run("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "70", "-Z", "1400", join(dir, "in"), "--out", join(dir, "out.jpg")], 15_000);
		return await readFile(join(dir, "out.jpg"));
	} finally { await rm(dir, { recursive: true, force: true }); }
}

export type LinkView = { view: "frame"; url: string } | { view: "pdf"; file: string; pdfUrl: string } | { view: "reader"; title: string; byline?: string; site?: string; html: string; pdfUrl?: string; url: string } | { view: "safari"; url: string; reason: string };

async function asPdf(pdfUrl: string, referer?: string): Promise<LinkView | undefined> {
	const file = await fetchPdf(pdfUrl, referer);
	return file ? { view: "pdf", file, pdfUrl } : undefined;
}

/** An HTML answer: the paper's PDF, else the frame when allowed, else the reader view, else Safari. */
async function fromHtml(r: Response, url: string, final: string): Promise<LinkView> {
	const framing = frameAllowed(r.headers);
	// Loaded when a link is first read: phi's server starts without a DOM (flow-hub-imports.test.mjs).
	const [{ Readability }, { parseHTML }] = await Promise.all([import("@mozilla/readability"), import("linkedom")]);
	const { document } = parseHTML((await r.text()).slice(0, htmlLimit));
	const pdfUrl = paperPdfFromPage(document, final);
	const pdf = pdfUrl && await asPdf(pdfUrl, final);
	if (pdf) return pdf;
	if (framing.ok && r.ok) return { view: "frame", url };
	const site = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content") ?? new URL(final).hostname;
	const art = new Readability(document as unknown as Document, { charThreshold: 200 }).parse();
	if (!art?.content || (art.textContent ?? "").trim().length < 200) return { view: "safari", url, reason: r.ok ? "no readable article on the page" : `the site answered ${r.status}` };
	const { document: out } = parseHTML(`<html><body><article>${art.content}</article></body></html>`);
	const root = out.querySelector("article")!;
	clean(root, final);
	await inlineImages(root, final);
	return { view: "reader", url: final, title: art.title || site, byline: art.byline || undefined, site, html: root.innerHTML, ...(pdfUrl ? { pdfUrl } : {}) };
}

/** Decide how the phone shows a web link: as a PDF, in the pane (frame), as a reader page, or (last) in Safari. */
export async function readLink(url: string): Promise<LinkView> {
	const direct = paperPdfFromUrl(url), early = direct && await asPdf(direct, url);
	if (early) return early;
	const r = await publicFetch(url, net.fetcher, AbortSignal.timeout(15_000), net.lookup).catch(() => "bad" as const);
	if (r === "private") return { view: "frame", url };
	if (r === "bad") return { view: "safari", url, reason: "the Mac could not load the page" };
	const final = (r as Response & { finalUrl?: string }).finalUrl ?? url, type = r.headers.get("content-type") ?? "text/html";
	if (isPdf(type)) { void r.body?.cancel().catch(() => {}); return await asPdf(final) ?? { view: "safari", url, reason: "the PDF is too large or did not download" }; }
	if (/html|xml/i.test(type) && Number(r.headers.get("content-length") ?? 0) <= htmlLimit) return fromHtml(r, url, final);
	void r.body?.cancel().catch(() => {});
	return frameAllowed(r.headers).ok ? { view: "frame", url } : { view: "safari", url, reason: "not a web page" };
}
