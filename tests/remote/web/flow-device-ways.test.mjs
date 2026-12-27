// @area ui-phone @speed pr
// brook 12-27 ("for ipad, think on a global mechanism"): one table says what each action that touches the Mac does on the Mac,
// the iPad and the iPhone (core/js/01c-device.ts). Rules, walked over the whole table on the real page:
// - every action names a way for each of the three, and a new one without an entry here fails;
// - VS Code: the app on the Mac, in the page on the iPad with words from the first moment, not offered on the iPhone;
// - the folder: Finder on the Mac, the Files tab elsewhere; never a request to the Mac's Finder from another device;
// - /code asks the same table.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { fakeRelay } from "../preview/rig.mjs";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { startRemoteRelayAgent } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { codeRelayAllowed } from "../../../plugins/remote/hub/code-server.ts";
import { registerHubPlugin } from "../../../plugins/core/hub-plugin.ts";

useBrowser();
const WAYS = { code: { mac: "app", pad: "page", phone: "" }, finder: { mac: "finder", pad: "files", phone: "files" } };
for (const [kind, width, height] of [["mac", 1920, 1080], ["mac", 402, 860], ["pad", 1180, 820], ["phone", 402, 860]]) test(`${kind} at ${width}px: every action goes this device's way`, { timeout: 60_000 }, async t => {
	const token = "w".repeat(32), secret = randomBytes(32).toString("base64url"), asked = [];
	let answer; const slow = new Promise(r => { answer = r; });
	const plugin = () => ({ route: (m, p, body) => p === "/api/reveal" ? body().then(b => { asked.push(b.how); return { status: 200, body: {} }; }) : p === "/api/code" ? (asked.push("page"), slow.then(() => ({ status: 502, body: { error: "code-server did not start" } }))) : undefined });
	registerHubPlugin("code", plugin, codeRelayAllowed);
	const hub = await startRemoteHub({ token, port: 0, plugins: [plugin] }), base = `http://127.0.0.1:${hub.port}`;
	t.after(() => hub.close());
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "s", cwd: "/tmp", messages: [{ id: "a", role: "assistant", text: "ready here", timestamp: Date.now() }], commands: [{ name: "code" }] }) });
	const page = await newPage(t, { viewport: { width, height } });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	if (kind === "mac") await page.goto(`${base}/#token=${token}`);
	else {
		const relay = await fakeRelay(), agent = startRemoteRelayAgent({ origin: relay.origin + "/", secret, localBase: base, localToken: token });
		t.after(() => { agent.stop(); relay.close(); });
		await agent.ready; await page.goto(`${relay.origin}/#key=${secret}`);
	}
	await page.locator("#messages").getByText("ready here").waitFor();
	const table = await page.evaluate(() => [deviceKind(), DEVICE_WAYS]);
	assert.deepEqual(table, [kind, WAYS]);
	// The buttons of the Info tab.
	await page.evaluate(() => { if (!wsState.insp) inspGo({ type: "open", tab: "info" }); });
	const names = await page.locator("#inspInfoBox [data-info]").allInnerTexts();
	assert.equal(names.includes("Open in VS Code"), !!WAYS.code[kind]);
	assert.equal(names.includes(kind === "mac" ? "Reveal in Finder" : "Show in Files"), true);
	await page.evaluate(() => document.querySelector('#inspInfoBox [data-info="finder"]').click());
	if (kind === "mac") await page.waitForFunction(() => true); else await page.waitForFunction(() => document.body.classList.contains("files-open") || wsState.inspTab === "files" || !document.getElementById("filesPanel").hidden);
	// /code.
	await page.fill("#input", "/code"); await page.evaluate(() => document.getElementById("form").requestSubmit());
	if (kind === "pad") {
		await page.getByText("Starting VS Code on the Mac…").waitFor();
		answer();
		await page.getByText("VS Code did not open: code-server did not start.").waitFor();
		assert.equal(await page.getByRole("button", { name: "Try again" }).isVisible(), true);
		await page.getByRole("button", { name: "Close Code" }).click();
		assert.equal(await page.locator("#codeView").isHidden(), true);
	} else if (kind === "phone") await page.getByText("VS Code opens on the Mac and the iPad").first().waitFor();
	else for (let i = 0; i < 100 && asked.length < 2; i++) await new Promise(r => setTimeout(r, 20));
	assert.deepEqual(asked, { mac: ["finder", "code"], pad: ["page"], phone: [] }[kind]);
	if (process.env.PHI_SHOTS) await page.screenshot({ path: `/tmp/phi-scratch/device-${kind}-${width}.png` });
});
