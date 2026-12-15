// @area ui-phone @speed pr
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// brook 11-05: a 4u mermaid diagram too wide for any layout showed as raw source on the phone.
// brook 12-15: his LR diagram (life session, tests/fixtures/mermaid-real.mmd) showed on the iPad as a flat "a -> b" list:
// the box art was fitted to 44 columns for every device. Now the phone gets a real drawing (SVG made on the Mac with
// beautiful-mermaid, no page script), as written where it fits and top-down where it does not; the box art and the
// outline stay only for diagrams that cannot be drawn. One case per layout (402, 1180, 1920).
import '../../helpers/hermetic.mjs';
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright";
import { renderRemoteMarkdown } from "../../../plugins/remote/session/remote-markdown.ts";
import { remoteMessages } from "../../../plugins/remote/session/remote-state.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { renderFitted } from "../../../plugins/core/mermaid.ts";

const real = readFileSync(new URL("../../fixtures/mermaid-real.mmd", import.meta.url), "utf8");
const kits = `flowchart TB
  subgraph You["You (Mac, iPhone, iPad)"]
    phi[Phi: agent workbench, phone remote, 4u]
  end
  subgraph Mac["Mac helpers"]
    kaji[Kaji: menu bar account rings]
    netkit[netkit: several Tailscale networks]
  end
  subgraph ML["ML work (DGX, A800s)"]
    mlkit[mlkit: job queue, serving, watch, deploy]
  end
  phi --> mlkit
  kaji --> phi`;

test("brook's diagram is drawn as SVG (both directions), with line breaks kept, and nothing that runs or fetches", () => {
	const html = renderRemoteMarkdown("Plan:\n\n```mermaid\n" + real + "\n```\n");
	assert.match(html, /<figure class="diagram drawn"/);
	assert.equal((html.match(/<svg /g) ?? []).length, 2, "as written (LR) and top-down");
	assert.doesNotMatch(html, /flowchart LR|a → b|diagram failed|<pre>/);
	assert.match(html, /<tspan[^>]*>question<\/tspan><tspan[^>]*>&#39;who roasts whom in 盟军&#39;<\/tspan>/, "<br/> is a line break");
	assert.match(html, /<tspan[^>]*>agent<\/tspan><tspan[^>]*>plans and checks<\/tspan>/, "AG gets its label though `Q --> AG` names it first");
	assert.doesNotMatch(html, /@import|googleapis|<script|\son\w+="/);
	assert.doesNotMatch(html, / id="arrowhead"/, "marker ids are made unique per diagram");
	const hostile = renderRemoteMarkdown("```mermaid\nflowchart LR\n  A[\"<script>alert(1)</script>\"] --> B[x<img src=x onerror=1>]\n  style A fill:red\" onload=\"alert(1)\n```");
	assert.doesNotMatch(hostile, /<script|<img|\son\w+="/, "labels and style values stay escaped text");
});

test("kinds the drawer lacks fall back to box art, then the outline (only for a diagram that truly cannot be drawn)", () => {
	assert.match(renderRemoteMarkdown("```mermaid\npie\n  \"a\": 1\n  \"b\": 2\n```"), /diagram failed|<pre>/);
	const outline = renderFitted(kits, 44).plain;
	assert.ok(Math.max(...outline.map(l => [...l].length)) <= 44, "the outline fits the phone column");
	assert.match(renderFitted("flowchart LR\n  a[A] --> b[B]", 44).plain.join("\n"), /┌/, "small diagrams keep their boxes");
});

const viewports = [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]];
for (const [name, viewport] of viewports) {
	test(`brook's diagram on ${name}: one drawing, inside the message, labels readable`, async t => {
		const tk = "m".repeat(32);
		const hub = await startRemoteHub({ token: tk, port: 0 });
		const browser = await chromium.launch();
		t.after(async () => { await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		const raw = [{ role: "user", content: "draw it", timestamp: 1 }, { role: "assistant", content: [{ type: "text", text: "Here:\n\n```mermaid\n" + real + "\n```\n\nDone." }], timestamp: 2 }];
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${tk}` }, body: JSON.stringify({ name: "life", named: true, cwd: "/tmp", busy: false, messages: remoteMessages(raw) }) });
		const ctx = await browser.newContext({ viewport, hasTouch: name !== "monitor", serviceWorkers: "block" });
		const page = await ctx.newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${tk}`);
		await page.locator(".msg.assistant .diagram.drawn").first().waitFor();
		const shown = await page.evaluate(() => [...document.querySelectorAll(".diagram.drawn svg")].filter(s => s.getBoundingClientRect().width > 0).map(s => {
			const r = s.getBoundingClientRect(), fig = s.closest("figure").getBoundingClientRect(), box = s.viewBox.baseVal;
			const label = [...s.querySelectorAll("text")].find(x => /processor/.test(x.textContent)).getBoundingClientRect();
			return { w: r.width, h: r.height, figW: fig.width, figX: fig.x, x: r.x, scale: r.width / box.width, tall: box.height > box.width, labelH: label.height };
		}));
		assert.equal(shown.length, 1, "exactly one direction shows");
		const [d] = shown;
		assert.ok(d.h > 100, "drawn, not collapsed");
		assert.ok(d.scale >= 0.7, `never shrunk past 70% (${d.scale.toFixed(2)})`);
		assert.ok(d.labelH >= 8, `labels readable (${d.labelH})`);
		assert.ok(d.figX >= 0 && d.figX + d.figW <= viewport.width + 1, "the figure stays inside the screen");
		if (name === "monitor") assert.ok(!d.tall, "a wide screen shows it as written (LR)");
		if (name === "iPhone") assert.ok(d.tall && d.w <= d.figW + 1, `the phone shows it top-down, fitting the column ${JSON.stringify(d)}`);
		mkdirSync(".shots", { recursive: true });
		await page.locator(".msg.assistant .diagram.drawn").first().screenshot({ path: `.shots/mermaid-${name}.png` });
	});
}
