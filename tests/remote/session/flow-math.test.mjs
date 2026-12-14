// @area ui-phone @speed pr
// brook 2026-12-03: "$$A = \begin{bmatrix} 1 & 2 \\ 2 & 4 \end{bmatrix}$$ ... the iPad showed it raw, with '\\' eaten as a markdown escape."
// The phone renders $…$ and $$…$$ as MathML (KaTeX on the Mac, no CDN, no fonts); math spans are cut out before Markdown
// runs and put back after. Same detector as the Mac TUI (plugins/core/math-spans.ts): currency like $0.60 stays text.
// Real messages from the phi-learn session; one layout case per width (402, 1180, 1920).
import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync } from "node:fs";
import { webkit } from "playwright";
import { renderRemoteMarkdown } from "../../../plugins/remote/session/remote-markdown.ts";
import { remoteMessages } from "../../../plugins/remote/session/remote-state.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const brook = String.raw`Aha, first make these equations readable in ipad. Now it's weird.
$$A = \begin{bmatrix} 1 & 2 \\ 2 & 4 \end{bmatrix}$$
Just this, so that i guess our rendering is not good right now`;
const learn = {
	cases: String.raw`$$\text{YES share} = \begin{cases} \$1 & \text{if it happens} \\ \$0 & \text{if not} \end{cases}$$`,
	payoff: String.raw`Each pair: $$\$1 \;\rightarrow\; 1\ \text{YES} + 1\ \text{NO}$$`,
	lora: String.raw`$$y = Wx + \tfrac{\alpha}{r}\, B A\, x$$`,
	brace: String.raw`$$\underbrace{W}_{1000\times1000} = \underbrace{A}_{1000\times 8}\;\underbrace{B}_{8\times1000}$$`,
	currency: "Someone wants YES at $0.60 and someone else wants NO at $0.40. You pay $0.40 for **NO**.",
};
const mtr = html => (html.match(/<mtr>/g) ?? []).length;

test("brook's bmatrix renders as a 2x2 MathML table; the \\\\ row break is not eaten", () => {
	const html = renderRemoteMarkdown(brook);
	assert.match(html, /<div class="math-display"><span class="katex"><math[^>]*display="block"/);
	assert.equal(mtr(html), 2);
	assert.match(html, /<mo fence="true">\[<\/mo>/);
	assert.doesNotMatch(html, /\\begin\{bmatrix\}<|1 &amp; 2 \\ 2/);
	assert.match(html, /<p>Aha, first/); assert.match(html, /<p>Just this/);
});
test("pmatrix, cases and \\frac", () => {
	const p = renderRemoteMarkdown(String.raw`$$\begin{pmatrix} a & b \\ c & d \end{pmatrix}$$`);
	assert.equal(mtr(p), 2); assert.match(p, /<mo fence="true">\(<\/mo>/);
	const c = renderRemoteMarkdown(learn.cases);
	assert.equal(mtr(c), 2); assert.match(c, /<mo fence="true">\{<\/mo>/); assert.match(c, /if it happens/);
	assert.match(renderRemoteMarkdown("half is $\\frac{1}{2}$."), /<mfrac><mn>1<\/mn><mn>2<\/mn><\/mfrac>/);
});
test("inline stays in its paragraph; display is its own block", () => {
	const html = renderRemoteMarkdown("so $x^2$ grows, and\n\n$$x^2$$");
	assert.match(html, /<p>so <span class="katex"><math xmlns="[^"]+"><semantics><mrow><msup>/);
	assert.match(html, /<div class="math-display"><span class="katex"><math[^>]*display="block"/);
	assert.doesNotMatch(html, /<p><div/);
});
test("currency stays text; code is untouched; bad LaTeX shows raw in code", () => {
	assert.equal(renderRemoteMarkdown(learn.currency), "<p>Someone wants YES at $0.60 and someone else wants NO at $0.40. You pay $0.40 for <strong>NO</strong>.</p>\n");
	assert.match(renderRemoteMarkdown("use `$x^2$` here"), /<code>\$x\^2\$<\/code>/);
	assert.match(renderRemoteMarkdown("$$\\begin{foo}x$$"), /<pre class="math-raw"><code>\$\$\\begin\{foo\}x\$\$<\/code><\/pre>/);
	assert.doesNotMatch(renderRemoteMarkdown("$\\href{javascript:alert(1)}{x}$ <script>"), /<script|href=/);
});
test("real phi-learn messages all render, none raw", () => {
	for (const [k, s] of Object.entries(learn)) if (k !== "currency") {
		const html = renderRemoteMarkdown(s).replace(/<annotation[\s\S]*?<\/annotation>/g, "");
		assert.match(html, /<math/, k); assert.doesNotMatch(html, /\\text\{|\\begin|\\underbrace|math-raw/, k);
	}
});

const viewports = [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]];
for (const [name, viewport] of viewports) {
	test(`math on ${name}: the matrix is drawn as a 2-row table that fits the column`, async t => {
		const tk = "m".repeat(32);
		const hub = await startRemoteHub({ token: tk, port: 0 });
		const browser = await webkit.launch();
		t.after(async () => { await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		const raw = [{ role: "user", content: brook, timestamp: 1 }, { role: "assistant", content: [{ type: "text", text: `${learn.cases}\n\n${learn.lora}\n\n${learn.currency}` }], timestamp: 2 }];
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${tk}` }, body: JSON.stringify({ name: "learn", named: true, cwd: "/tmp", busy: false, messages: remoteMessages(raw) }) });
		const ctx = await browser.newContext({ viewport, hasTouch: name !== "monitor", serviceWorkers: "block" });
		const page = await ctx.newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${tk}`);
		const matrix = page.locator(".msg.user .math-display math mtable").first();
		await matrix.waitFor();
		const box = await matrix.boundingBox(), row = await page.locator(".msg.user .math-display mtr").first().boundingBox();
		assert.ok(box.height > row.height * 1.8, "two rows stacked, not one line");
		const msg = await page.locator(".msg.user").first().boundingBox();
		assert.ok(box.x >= msg.x - 1 && box.x + box.width <= msg.x + msg.width + 1, "fits the message");
		assert.equal(await page.locator(".msg.assistant .math-display").count(), 2);
		assert.match(await page.locator(".msg.assistant").first().innerText(), /\$0\.60 and someone else wants NO at \$0\.40/);
		mkdirSync(".shots", { recursive: true });
		await page.screenshot({ path: `.shots/math-${name}.png` });
	});
}
