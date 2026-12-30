// @area ui-phone @speed pr
// tools 2026-12-28: the gateway is a card in Settings > Accounts, not a section: "show configured vs verified separately", accounts from the
// existing source only. brook 12-28: its switch works; when it cannot, the line under it says why. The real hub, page and route, with a fake account command and
// a fake svkit state and gateway. iPhone 402, iPad 1180, monitor 1920.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fakeSvkit, OFF, ON } from "../../helpers/fake-svkit.mjs";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "gw-page-")));
process.env.PHI_HOME = dir; process.env.PHI_PACKAGES = join(import.meta.dirname, "../../..");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { gatewayHub } = await import("../../../plugins/remote/hub/gateway.ts");
const token = "g".repeat(32), stateFile = join(dir, "state.json"), keyFile = join(dir, "client-key"), modelsFile = join(dir, "models.json");
const ACCOUNTS = { accounts: [{ id: "c1", provider: "claude", label: "Work", text: "80% left", status: "ok" }], providers: [], add: [] };
const accounts = () => ({ route: (method, path) => method === "GET" && path === "/api/accounts" ? { status: 200, body: ACCOUNTS } : undefined });
useBrowser();
const state = services => writeFileSync(stateFile, JSON.stringify({ heartbeat: Date.now() / 1000, services }));
const RUNS = { cliproxy: { pid: 7 } }, parts = (state, reason = null) => [{ name: "copy", state }, { name: "tunnel", state, reason }];
const svkit = fakeSvkit(dir, { status: ON });
let hub, gateway, healthy = true;
test.before(async () => {
	writeFileSync(keyFile, "k"); writeFileSync(modelsFile, JSON.stringify({ providers: { x: { baseUrl: "https://example.com" } } }));
	gateway = createServer((req, res) => { res.writeHead(healthy ? 200 : 500); res.end(JSON.stringify({ data: Array.from({ length: 12 }, (_, i) => ({ id: `m${i}` })) })); });
	await new Promise(r => gateway.listen(0, "127.0.0.1", r));
	hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: dir, plugins: [accounts, gatewayHub({ stateFile, keyFile, modelsFile, origin: `http://127.0.0.1:${gateway.address().port}`, freshMs: 0, svkit: svkit.cmd, mackit: [join(dir, "no-mackit")] })] });
});
test.after(async () => { await hub.close(); gateway.closeAllConnections(); gateway.close(); });

async function open(t, viewport) {
	const page = await newPage(t, { viewport, hasTouch: viewport.width < 1900 }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`http://127.0.0.1:${hub.port}/#token=${token}`);
	await page.waitForFunction(() => typeof showSettings === "function" && !!token);
	await page.evaluate(() => showSettings());
	return { page, errors };
}
for (const [name, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) test(`${name}: under the accounts: the state, configured and verified apart; the switch turns it off and on, and says why when it may not`, async t => {
	healthy = true; state(RUNS); svkit.say({ status: { ...ON, parts: parts("on") } });
	const { page, errors } = await open(t, viewport), card = page.locator("#gatewayRows");
	await page.waitForFunction(() => /lists 12 models/.test(document.getElementById("gatewayRows")?.textContent ?? ""));
	await page.evaluate(() => document.querySelector('[data-set-nav="accounts"]').click());
	assert.equal(await page.locator('[data-set-nav="gateway"], #set-gateway').count(), 0, "no section of its own");
	assert.match(await page.locator("#accountsRows").innerText(), /Work/); assert.equal(await page.locator("#set-accounts #accountsRows ~ #gatewayRows").count(), 1);
	assert.doesNotMatch(await card.textContent(), /Work/, "no second list of accounts");
	await card.scrollIntoViewIfNeeded();
	const text = await card.innerText();
	for (const words of [/Local gateway\s+On/, /It cannot be turned off while something uses it/, /Runs with it\s+All run\./, /Configured\s+Client key present\. No provider in Pi's models\.json points here\./, /Verified\s+\d\d:\d\d: it answers and lists 12 models\. No model was called\./, /127\.0\.0\.1:\d+\/v1/]) assert.match(text, words);
	const sw = card.getByRole("switch", { name: "Local gateway" });
	const shot = async n => { if (process.env.GW_SHOTS) await page.screenshot({ path: join(process.env.GW_SHOTS, `gw-${viewport.width}-${n}.png`) }); };
	const shows = (on, words) => page.waitForFunction(([on, words]) => { const el = document.getElementById("gatewayRows"), b = el.querySelector("[role=switch]"); return b?.getAttribute("aria-checked") === String(on) && !b.disabled && new RegExp(words).test(el.textContent); }, [on, words]);
	assert.equal(await sw.isDisabled(), false); assert.equal(await sw.getAttribute("aria-checked"), "true"); await shot("on");
	svkit.say({ status: ON, turn: { ...ON, error: { code: "busy", message: "last request 3 min ago; it counts as unused after 15 min" } }, ms: 700 });
	await sw.click(); await card.getByText("Checking whether it is in use, then turning off").waitFor(); assert.equal(await sw.isDisabled(), true); await shot("busy");
	await shows(true, "Still on: last request 3 min ago"); await shot("refused");
	assert.equal(await sw.getAttribute("aria-describedby"), "gw-why");
	healthy = false; state({ cliproxy: { pid: null } }); svkit.say({ status: { ...OFF, parts: parts("off") }, turn: OFF });
	await sw.click(); await shows(false, "Local gatewayOff.*All off"); await shot("off");
	healthy = true; state(RUNS); svkit.say({ status: { ...ON, parts: parts("failing", "exit 255") }, turn: ON });
	await sw.click(); await shows(true, "copy: failing. tunnel: exit 255.*lists 12 models"); assert.doesNotMatch(await card.textContent(), /3 min ago/, "an old refusal is gone");
	const fit = await card.evaluate(el => ({ over: el.scrollWidth - el.clientWidth, right: Math.max(...[...el.querySelectorAll("*")].map(x => x.getBoundingClientRect().right)) }));
	assert.ok(fit.over <= 0 && fit.right <= viewport.width, JSON.stringify(fit));
	assert.deepEqual(errors, []);
});

test("a gateway that does not answer, one that is off, and one that is not there", async t => {
	healthy = false; state(RUNS); svkit.say({ status: { ...ON, canSwitch: false, reason: "the running svkit is older than on/off; it needs one restart" } });
	const a = await open(t, { width: 1180, height: 820 });
	await a.page.waitForFunction(() => /does not answer/.test(document.getElementById("gatewayRows")?.textContent ?? ""));
	assert.doesNotMatch(await a.page.locator("#gatewayRows").textContent(), /lists|it answers/);
	assert.equal(await a.page.locator("#gatewayRows [role=switch]").isDisabled(), true); assert.match(await a.page.locator("#gw-why").textContent(), /needs one restart/);
	state({ cliproxy: { pid: null } }); svkit.say({ status: OFF });
	const b = await open(t, { width: 1180, height: 820 });
	await b.page.waitForFunction(() => document.querySelector("#gatewayRows [role=switch]")?.getAttribute("aria-checked") === "false");
	assert.doesNotMatch(await b.page.locator("#gatewayRows").textContent(), /lists/);
	state({});
	const c = await open(t, { width: 1180, height: 820 });
	await c.page.waitForFunction(() => document.getElementById("gatewayRows")?.hidden === true);
	assert.match(await c.page.locator("#accountsRows").textContent(), /Work/, "the accounts stay");
	assert.deepEqual([...a.errors, ...b.errors, ...c.errors], []);
});

// CI on #473: a page whose hub answered without a gateway state threw "reading 'why'" when Settings opened.
test("an answer without a state is a failed read, not a broken page", async t => {
	healthy = true; state(RUNS); svkit.say({ status: ON });
	const { page, errors } = await open(t, { width: 1180, height: 820 });
	await page.route("**/api/gateway", r => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
	await page.evaluate(() => showSettings());
	await page.waitForFunction(() => /Could not read it from the Mac/.test(document.getElementById("gatewayRows")?.textContent ?? ""));
	assert.deepEqual(errors, []);
});

test("a read that fails claims no state", async t => {
	healthy = true; state(RUNS); svkit.say({ status: ON });
	const { page } = await open(t, { width: 1180, height: 820 });
	await page.waitForFunction(() => /lists 12 models/.test(document.getElementById("gatewayRows")?.textContent ?? ""));
	await page.route("**/api/gateway", r => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"x"}' }));
	await page.evaluate(() => showSettings());
	await page.waitForFunction(() => /Could not read it from the Mac/.test(document.getElementById("gatewayRows")?.textContent ?? ""));
	assert.equal(await page.locator("#gatewayRows [role=switch]").count(), 0); assert.doesNotMatch(await page.locator("#gatewayRows").textContent(), /12 models|reaches/);
});
