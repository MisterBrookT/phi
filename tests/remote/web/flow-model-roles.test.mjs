// @area ui-phone @speed pr
// brook 12-19: "Page model picker (Ctrl+L, Mac and phone): same three tabs, same file." and "one row per model in a role; effort
// is set on that row." Rule, at iPhone 402, iPad 1180 and monitor 1920: the model sheet has a Roles tab when the command is there;
// a role's list is changed, reordered and saved; a model already in the role goes back to its row; a slow read shows
// Loading and then the roles; a save cut off after it was written says Saved, one that was not says Not saved. Without the
// command there is no tab and the model sheet is as before.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { fakeModelRoles } from "../../helpers/fake-model-roles.mjs";
import { modelRolesHub } from "../../../plugins/remote/hub/model-roles.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const dir = mkdtempSync(join(tmpdir(), "mr-")), fake = fakeModelRoles(dir), token = "m".repeat(32);
useBrowser();
test.after(() => rmSync(dir, { recursive: true, force: true }));

async function sheet(t, viewport, touch, limits = {}) {
	const hub = await startRemoteHub({ token, port: 0, transports: [], plugins: [modelRolesHub({ answerMs: 150, freshMs: 1, ...limits })] });
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`, model = { id: "phi-anthropic/claude-opus-5-5", name: "Opus" };
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, model, models: [model], messages: [{ id: "u", role: "user", text: "hi" }] }) });
	const page = await newPage(t, { viewport, hasTouch: touch, isMobile: touch }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${base}/v1/#token=${token}`);
	await page.waitForSelector("#messages .msg", { state: "attached" });
	const asked = page.waitForResponse(r => r.url().endsWith("/api/model-roles"));
	await page.evaluate(() => openModel());
	await page.waitForSelector("#modelSheet:not([hidden])"); await asked;
	return { page, errors, note: text => page.locator(".mr-note", { hasText: text }).waitFor() };
}
test.beforeEach(() => { process.env.PHI_PACKAGES = dir; fake.reset(); });

for (const [layout, viewport, touch] of [["iPhone", { width: 402, height: 874 }, true], ["iPad", { width: 1180, height: 820 }, true], ["monitor", { width: 1920, height: 1080 }, false]]) {
	test(`${layout}: Roles > worker: change, effort, order, save; a slow read shows Loading first`, async t => {
		fake.mode({ readMs: 600 });
		const { page, errors, note } = await sheet(t, viewport, touch);
		await page.locator('[data-mr-tab="roles"]').click(); await note("Loading");
		const worker = page.locator('[data-mr-role="worker"]'); await worker.waitFor(); fake.mode({});
		assert.match(await worker.textContent(), /claude-opus-5-5:low.*gemini-4-neon:low not signed in/);
		assert.equal(await page.locator("#modelList").isVisible(), false, "roles replace the model list");
		await worker.click(); await page.locator('[data-mr-change="0"]').click();
		assert.match(await page.locator('[data-mr-model="phi-codex/gpt-6.3-astra"]').textContent(), /in list/);
		await page.locator("#mrQ").fill("sonnet"); await page.locator('[data-mr-model="phi-anthropic/claude-sonnet-5-5"]').click();
		await page.locator('[data-mr-effort="0"]').selectOption("high");
		await page.locator('[data-mr-move="2:-1"]').click(); await page.locator('[data-mr-remove="2"]').click();
		await page.locator('[data-mr-change="-1"]').click(); await page.locator("#mrQ").fill("gemini"); await page.locator('[data-mr-model="antigravity-acp/gemini-4-neon"]').click();
		assert.equal(await page.locator("[data-mr-effort]").count(), 2, "no second row for a model already in the role");
		assert.equal(await page.evaluate(() => document.activeElement?.dataset.mrEffort), "1", "its row is focused");
		const box = await page.locator("[data-mr-save]").boundingBox(), sel = await page.locator('[data-mr-effort="0"]').boundingBox();
		assert.ok(box.x >= 0 && box.x + box.width <= viewport.width && sel.x + sel.width <= viewport.width, "fits the width");
		if (layout === "iPhone") assert.ok((await page.locator('[data-mr-remove="0"]').boundingBox()).height >= 44, "big touch targets");
		await page.locator("[data-mr-save]").click(); await note("Saved to models.yaml");
		assert.deepEqual(fake.roles().worker, [{ provider: "phi-anthropic", id: "claude-sonnet-5-5", thinking: "high" }, { provider: "antigravity-acp", id: "gemini-4-neon", thinking: "low" }]);
		if (!touch) { await page.keyboard.press("Tab"); assert.equal(await page.locator("#modelList").isVisible(), true, "Tab goes back to Models"); }
		assert.deepEqual(errors, []);
	});
}

for (const [name, mode, text] of [["written", { hangAfterSave: true }, "Saved to models.yaml"], ["not written", { hangAfterSave: true, dropSave: true }, "Not saved"]]) {
	test(`a save cut off by the time limit, ${name}: the page reads again and says "${text}"`, async t => {
		const { page, errors, note } = await sheet(t, { width: 1180, height: 820 }, true, { limitMs: 3000, answerMs: 500 });
		await page.locator('[data-mr-tab="roles"]').click(); await page.locator('[data-mr-role="worker"]').click();
		await page.locator('[data-mr-remove="0"]').click(); fake.mode(mode); await page.locator("[data-mr-save]").click();
		await note(text); assert.equal(fake.roles().worker.length, mode.dropSave ? 3 : 2); assert.deepEqual(errors, []);
	});
}

test("without the command: no tabs, the model list as before, Tab does nothing special", async t => {
	process.env.PHI_PACKAGES = "";
	const { page, errors } = await sheet(t, { width: 1920, height: 1080 }, false);
	assert.equal(await page.locator(".mr-tabs").isVisible(), false); assert.equal(await page.locator("#modelList").isVisible(), true);
	await page.keyboard.press("Tab"); assert.equal(await page.locator("#modelList").isVisible(), true);
	assert.equal(await page.locator("#mrPane").isVisible(), false); assert.deepEqual(errors, []);
});
