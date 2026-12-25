// @area ui-phone @speed pr
// brook 2026-12-19: the /health views on the page, from the + menu; tables scroll sideways on the phone, never the page.
// 2026-12-25 (M6): the tab is phi's, pi-x only makes the data. Rules: a slow view still opens; an answer that comes after a
// newer choice is dropped; text from the command is shown as text; no command, no Health in the + menu.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { fakeHealth } from "../../helpers/fake-health.mjs";
import { healthHub } from "../../../plugins/remote/hub/health.ts";

const dir = mkdtempSync(join(tmpdir(), "hl-")), fake = fakeHealth(dir); useBrowser();
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts"), token = "h".repeat(32);
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], plugins: [healthHub({ answerMs: 400, freshMs: 0 })], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); rmSync(dir, { recursive: true, force: true }); });
test.beforeEach(() => { process.env.PHI_PACKAGES = dir; fake.reset(); });

async function open(t, width, height) {
	const page = await newPage(t, { viewport: { width, height }, hasTouch: width < 1900 }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	const asked = page.waitForResponse(r => r.url().endsWith("/api/health-tab"));
	await page.goto(`${base}/v2/#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 }); await asked;
	if (process.env.PHI_PACKAGES) await page.waitForFunction(() => tabKinds.get("health").plus === "Health", null, { timeout: 15000 });
	return { page, errors };
}
const plus = page => page.evaluate(() => { document.body.classList.add("show-side"); document.getElementById("side-new").click(); });

for (const [layout, width, height] of [["iPhone", 402, 874], ["iPad", 1180, 820], ["monitor", 1920, 1080]]) test(`${layout} ${width}: + menu > Health, a slow view, a repo, and the table scrolls in its own box`, async t => {
	const { page, errors } = await open(t, width, height);
	await plus(page); await page.locator('.menu button[data-item="Health"]').click();
	await page.evaluate(() => document.body.classList.remove("show-side"));
	const box = page.locator(".term.on .hl"), title = text => box.locator("h3", { hasText: text });
	await title("Health").waitFor({ timeout: 15000 });
	assert.match(await box.innerText(), /✗ dev: phi main red/); assert.match(await box.innerText(), /<b>not bold<\/b>/);
	fake.mode({ slow: "dev", ms: 600 });
	await box.locator('.hl-nav [data-v="dev"]').first().click(); await title("Dev").waitFor({ timeout: 15000 });
	assert.equal(await box.locator("table tr").count(), 9, "a header and eight repos");
	const fit = await box.locator(".hl-scroll").evaluate(e => ({ sw: e.scrollWidth, cw: e.clientWidth, page: document.documentElement.scrollWidth, vw: innerWidth }));
	assert.ok(fit.page <= fit.vw, "the page never scrolls sideways");
	assert.equal(fit.sw > fit.cw, width < 700, "only the phone's table scrolls");
	if (process.env.PHI_SHOTS) { mkdirSync(process.env.PHI_SHOTS, { recursive: true }); await page.screenshot({ path: join(process.env.PHI_SHOTS, `health-${width}.png`) }); }
	const late = page.waitForResponse(async r => r.url().includes("/api/health/run/") && (await r.json()).view === "dev", { timeout: 15000 });
	await box.locator('.hl-nav [data-v="dev"]').first().click(); await box.locator('.hl-nav [data-v="mac"]').click();
	await title("mac detail").waitFor({ timeout: 15000 }); await (await late).finished(); await page.evaluate(() => new Promise(requestAnimationFrame));
	assert.equal(await title("mac detail").count(), 1, "the slow Dev answer does not replace Mac");
	fake.mode({});
	await box.locator('.hl-nav [data-v="dev"]').first().click(); await box.locator('td [data-v="kestrel"]').click(); await title("kestrel detail").waitFor({ timeout: 15000 });
	assert.deepEqual(errors, []);
});

// 2026-12-25: a view can take over a minute or fail. The page says it is loading, then what went wrong; the other views stay one
// click away, and Try again asks for the same view.
test("iPhone 402: a slow view says it is loading; a failed one keeps the other views and can be tried again", async t => {
	const { page, errors } = await open(t, 402, 874);
	await plus(page); await page.locator('.menu button[data-item="Health"]').click();
	await page.evaluate(() => document.body.classList.remove("show-side"));
	const box = page.locator(".term.on .hl"), title = text => box.locator("h3", { hasText: text }), nav = v => box.locator(`.hl-nav [data-v="${v}"]`).first();
	await title("Health").waitFor({ timeout: 15000 });
	fake.mode({ slow: "agents", ms: 2000 });
	await nav("agents").click(); await box.locator("pre", { hasText: "Loading…" }).waitFor({ timeout: 2500 });
	assert.equal(await nav("agents").getAttribute("aria-pressed"), "true");
	await title("agents detail").waitFor({ timeout: 15000 });
	fake.mode({ crash: true });
	await nav("dev").click(); await box.getByText("Health did not load: The health command failed").waitFor({ timeout: 15000 });
	fake.mode({});
	await nav("mac").click(); await title("mac detail").waitFor({ timeout: 15000 });
	fake.mode({ crash: true });
	await nav("agents").click(); const again = box.getByRole("button", { name: "Try again" }); await again.waitFor({ timeout: 15000 });
	fake.mode({});
	await again.click(); await title("agents detail").waitFor({ timeout: 15000 });
	assert.deepEqual(errors, []);
});

test("without the command the + menu has no Health", async t => {
	process.env.PHI_PACKAGES = "";
	const { page } = await open(t, 1920, 1080);
	assert.equal(await page.evaluate(() => kindsHere().some(k => k.plus === "Health")), false);
});
