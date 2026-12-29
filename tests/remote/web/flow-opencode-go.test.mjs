// @area ui-phone @speed pr
// brook 2026-12-28: OpenCode Go is a row of the one Accounts list, first of the accounts phi manages itself. The page has no field for the
// key: it says that the window on the Mac asks. It shows what failed, what port 8318 still has, and all of it again after a reload.
// The real page, hub and routes; a fake window and Keychain. iPhone 402, iPad 1180, monitor 1920.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { fakeAccounts } from "../../helpers/fake-accounts.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "go-page-"))), agent = join(dir, "agent"), auth = join(agent, "auth.json"), gatewayFile = join(dir, "config.yaml"), token = "g".repeat(32), fake = fakeAccounts(dir);
mkdirSync(agent); Object.assign(process.env, { PHI_HOME: dir, PI_CODING_AGENT_DIR: agent, PHI_PACKAGES: dir }); useBrowser(process.env.PHI_TEST_WEBKIT ? "webkit" : "chromium");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts"), { accountsHub } = await import("../../../plugins/remote/hub/accounts.ts"), { openCodeGo } = await import("../../../plugins/remote/hub/opencode-go.ts"), { LOOKUP } = await import("../../../plugins/remote/hub/opencode-go-key.ts");
let close, hub, windows = 0;
const run = async (cmd, args) => { if (cmd.endsWith("security")) return 0; if (args.at(-1) === "connect") { windows++; return new Promise(done => { close = code => { if (code === 0 || code === 3) writeFileSync(auth, JSON.stringify({ "opencode-go": { type: "api_key", key: LOOKUP } })); done(code); }; }); } writeFileSync(auth, "{}"); return 0; };
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: dir, plugins: [accountsHub({ go: openCodeGo({ run, gatewayFile }), freshMs: 0 })] }); });
test.after(() => hub.close());

for (const [name, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) test(`${name}: add, a failure, a reload, connected, replace, remove`, { timeout: 60_000 }, async t => {
	fake.reset(); writeFileSync(auth, "{}"); writeFileSync(gatewayFile, `https://opencode.ai/inference/go/openai/v1\n# ${name}\n`); windows = 0;
	const page = await newPage(t, { viewport, serviceWorkers: "block", hasTouch: viewport.width < 1900 }), errors = []; page.on("pageerror", e => errors.push(e.message));
	const settings = async () => { await page.waitForFunction(() => typeof showSettings === "function" && !!token && !!accountsData, null, { timeout: 20_000 }); await page.evaluate(() => { showSettings(); setPage("accounts"); }); };
	const box = page.locator("#accountsRows"), button = text => box.getByRole("button", { name: text, exact: true }), says = text => box.getByText(text).waitFor(), shot = async what => { if (process.env.GO_SHOTS) await page.screenshot({ path: join(process.env.GO_SHOTS, `${what}-${viewport.width}.png`) }); };
	await page.goto(`http://127.0.0.1:${hub.port}/#token=${token}`); await settings(); await box.getByText("claude one").waitFor();
	await button("Add account").click(); await button("OpenCode Go").click(); await says("A window on the Mac asks for the key."); assert.equal(await box.locator("input").count(), 0, "no field"); await shot("add");
	await button("Open the window on the Mac").click(); await says("Paste the key in the window on the Mac"); assert.equal(await box.locator("input").count(), 0, "no field"); assert.equal(windows, 1);
	close(4); await says("The Keychain did not take the key. Nothing was changed."); await button("Try again").click(); await says("Paste the key in the window on the Mac"); assert.equal(windows, 2);
	await page.reload(); await page.waitForFunction(() => typeof signin !== "undefined" && signin?.id === "opencode-go", null, { timeout: 20_000 }); await settings(); await says("Paste the key in the window on the Mac"); assert.equal(windows, 2, "a reload opens no second window"); await shot("open");
	close(3); await says("Key saved"); await button("Done").click();
	const row = box.locator(".acct-row", { hasText: "OpenCode Go" }); await row.waitFor(); await says(/port 8318 still has another key/); assert.equal(await box.getByText("claude one").count(), 1);
	await row.locator(".acct-line").click(); await button("Replace key").scrollIntoViewIfNeeded(); await shot("row"); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing is wider than the page");
	await button("Replace key").click(); await says("Paste the key in the window on the Mac"); await button("Cancel").click(); await row.waitFor(); assert.ok(JSON.parse(readFileSync(auth, "utf8"))["opencode-go"], "a cancelled replacement keeps what was there");
	if (!await button("Remove").count()) await row.locator(".acct-line").click();
	await button("Remove").click(); await says(/Pi stops using it. The key stays in the Mac's Keychain/); await button("Remove from Phi").click(); await row.waitFor({ state: "detached" }); await says(/still has its own copy/); assert.deepEqual(errors, []);
});
