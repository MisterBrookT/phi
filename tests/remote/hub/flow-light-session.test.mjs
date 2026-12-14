// @area ui-phone @speed pr
// Opening a session sends tool rows as Pi's previews; Ctrl+O loads the full text. Phone in a real browser.
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { relayAllowed } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";

test("first load is light (tool text cut to Pi's preview), Ctrl+O shows the full output", async t => {
	const tk = "l".repeat(32), hub = await startRemoteHub({ token: tk, port: 0 });
	const browser = await chromium.launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${tk}`, "content-type": "application/json" };
	const big = "line of output\n".repeat(2000) + "THE END";
	const messages = [{ id: "u", role: "user", text: "go" }, { id: "a", role: "assistant", text: "done", tools: [{ id: "toolu_1", name: "bash", call: "$ ls", input: "ls", output: big, preview: "... (1996 earlier lines, ctrl+o to expand)\nline of output\nTHE END" }] }];
	await fetch(`${base}/agent/s1`, { method: "PUT", headers, body: JSON.stringify({ name: "s", cwd: "/tmp", busy: false, messages }) });
	const light = await (await fetch(`${base}/api/sessions/s1?after=0`, { headers })).json();
	const lt = light.changed[1][1].tools[0];
	assert.ok(lt.cut && lt.output === "" && lt.preview.endsWith("THE END"), "only Pi's preview is sent first");
	assert.ok(JSON.stringify(light).length < 3000);
	assert.ok(relayAllowed("/api/sessions/s1?tool=toolu_1", "GET"), "the relay lets the phone fetch it (the same read, a field selector)");
	assert.ok(!relayAllowed("/api/sessions/s1/tool/toolu_1", "GET"), "the old tool path is gone");
	const page = await browser.newPage({ viewport: { width: 402, height: 874 }, hasTouch: true });
	await page.goto(`${base}/#token=${tk}`);
	await page.waitForSelector("#messages .msg");
	await page.waitForSelector('details.tool[data-tool="toolu_1"]');
	await page.keyboard.press("Control+o");
	await page.waitForFunction(() => document.querySelector('details.tool[data-tool="toolu_1"]')?.textContent.split("line of output").length > 1000, null, { timeout: 5000 });
});
