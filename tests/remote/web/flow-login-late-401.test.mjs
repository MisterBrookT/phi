// @area relay/pins @speed pr
// tools 2026-12-26 (flow-only-you-browser hung in the gate of #372): the page asks the hub for its settings before anyone has
// logged in. Rule: a "not allowed" answer to a question asked with an older token never logs out the token entered since; one
// to the current token does.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

useBrowser();
const token = "l".repeat(32), dir = mkdtempSync(join(tmpdir(), "login-"));
let hub, base;
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p") }); base = `http://127.0.0.1:${hub.port}`;
	const r = await fetch(`${base}/agent/A`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ name: "alpha", pid: process.pid, cwd: dir, busy: false, messages: [{ role: "assistant", text: "hello from alpha" }] }) });
	assert.equal(r.status, 200);
});
test.after(() => hub?.close());

const login = async (page, value) => { await page.getByPlaceholder("Access token").fill(value); await page.getByRole("button", { name: "Connect" }).click(); };
const state = page => page.evaluate(() => ({ login: !document.getElementById("login").hidden, stored: localStorage.phiRemoteToken ?? "" }));

test("the answer to a question from before the login comes after it: brook stays logged in", async t => {
	const page = await newPage(t, { viewport: { width: 402, height: 874 } });
	let release, asked = 0; const held = new Promise(r => { release = r; }), answered = [];
	await page.route(u => u.pathname.startsWith("/api/"), async r => {
		if ((r.request().headers().authorization ?? "").trim() !== "Bearer") return r.continue();
		asked++; answered.push((async () => { const res = await r.fetch(); assert.equal(res.status(), 401); await held; await r.fulfill({ response: res }); })());
	});
	await page.goto(`${base}/v1/`);
	await page.waitForFunction(() => performance.getEntriesByType("navigation")[0].loadEventEnd > 0);
	await page.evaluate(() => new Promise(r => setTimeout(r, 0)));
	assert.ok(asked > 0, "the page asked something without a token");
	const late = page.waitForResponse(r => r.status() === 401);
	await login(page, token); release(); await late; await Promise.all(answered);
	await page.getByText("hello from alpha").waitFor({ timeout: 10000 });
	assert.deepEqual(await state(page), { login: false, stored: token });
});

test("a wrong token still leads back to the login, and is not kept", async t => {
	const page = await newPage(t, { viewport: { width: 402, height: 874 } });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "A"; });
	await page.goto(`${base}/v1/`);
	await login(page, "w".repeat(32));
	await page.waitForFunction(() => !localStorage.phiRemoteToken && !document.getElementById("login").hidden, null, { timeout: 10000 });
	await login(page, token);
	await page.getByText("hello from alpha").waitFor({ timeout: 10000 });
	assert.deepEqual(await state(page), { login: false, stored: token });
});
