// @area relay/pins @speed pr
// window.phiOpenCode() shows VS Code
// full-page in an iframe over the Feed; the same call toggles back. One case per layout.
import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { codeServerHub } from "../../../plugins/remote/hub/code-server.ts";

for (const [label, width] of [["iPhone", 402], ["iPad", 1180], ["monitor", 1920]]) test(`phiOpenCode toggles a full-page Code view (${label} ${width}px)`, async t => {
	const site = createServer((q, r) => r.end(`<h1>VS Code ${q.url}</h1>`)); await new Promise(r => site.listen(0, "127.0.0.1", r));
	const port = site.address().port, tk = "c".repeat(32);
	const hub = await startRemoteHub({ token: tk, port: 0, plugins: [codeServerHub({ port, up: async () => true, state: mkdtempSync("/tmp/codev-") + "/c.json", isDir: p => !/\.\w+$/.test(p) })] });
	const browser = await chromium.launch();
	t.after(async () => { await browser.close(); await hub.close(); site.close(); });
	const page = await (await browser.newContext({ viewport: { width, height: 860 } })).newPage();
	await page.goto(`http://127.0.0.1:${hub.port}/#token=${tk}`);
	await page.waitForFunction(() => typeof window.phiOpenCode === "function");
	await page.evaluate(() => window.phiOpenCode({ path: "/w/p/a.ts", line: 7 }));
	await page.frameLocator("#codeFrame").getByText("VS Code").waitFor();
	const box = await page.locator("#codeView").boundingBox();
	assert.deepEqual([box.x, box.y, box.width, box.height], [0, 0, width, 860], "full page");
	assert.match(await page.getAttribute("#codeFrame", "src"), new RegExp(`^http://127\\.0\\.0\\.1:${port}/\\?folder=%2Fw%2Fp&payload=`));
	if (process.env.PHI_SHOTS) await page.screenshot({ path: `.shots/code-view-${width}.png` });
	assert.equal(await page.evaluate(() => window.phiOpenCode()), false, "same call toggles back");
	assert.equal(await page.locator("#codeView").isHidden(), true);
	await page.evaluate(() => window.phiOpenCode());
	assert.equal(await page.locator("#codeView").isVisible(), true, "reopens where it was");
});
