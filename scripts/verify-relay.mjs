#!/usr/bin/env node
// Does the phone page that is served right now work, from the phone to the Mac and back? By hand, after a release: npm run test:relay
// The deployed relay and its real page, but a hub, a session and a pairing key made only for this: no real session, text or key is used.
// It opens the page as an iPhone, reads the session's text, and sends one message that must reach the Mac. Exit 0 = works.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright";

const LIMIT_MS = 100_000, TEXT = "FIXTURE-TEXT", SENT = "PHONE-SENT";
const pause = ms => new Promise(r => setTimeout(r, ms));
const key = bytes => randomBytes(bytes).toString("base64url");

/** True once the Mac side has been handed the phone's message. */
async function messageReached(url, headers, until) {
	while (Date.now() < until) {
		const r = await fetch(url, { headers }).catch(() => null), body = r?.status === 200 ? await r.text() : "";
		if (body.includes(SENT)) return true;
		if (!body) await pause(300);
	}
	return false;
}

// The first start only reads the relay's address, then starts this file again in a home of its own: the real ~/.phi is never opened.
if (!process.env.PHI_RELAY_CHECK_HOME) {
	const { cloudflareOrigin } = await import("../plugins/remote/transports/cloudflare/origin.ts"), address = cloudflareOrigin();
	if (!address) { console.error("relay check: no relay is set (config remote.cloudflare.origin)"); process.exit(1); }
	const home = mkdtempSync(join(tmpdir(), "phi-relay-check-")), browsers = join(homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright");
	const env = { PLAYWRIGHT_BROWSERS_PATH: browsers, ...process.env, HOME: home, PHI_HOME: join(home, ".phi"), PI_CODING_AGENT_DIR: join(home, ".pi/agent"), PHI_RELAY_CHECK_HOME: home, PHI_REMOTE_RELAY_URL: address, NODE_USE_ENV_PROXY: "1" };
	const r = spawnSync(process.execPath, [import.meta.filename], { stdio: "inherit", env });
	rmSync(home, { recursive: true, force: true }); process.exit(r.status ?? 1);
}
const origin = process.env.PHI_REMOTE_RELAY_URL;
const { startRemoteHub } = await import("../plugins/remote/hub/remote-hub.ts"), { startRemoteRelayAgent } = await import("../plugins/remote/transports/cloudflare/relay-agent.ts");
const limit = setTimeout(() => { console.error(`relay check: no answer in ${LIMIT_MS / 1000} s`); process.exit(1); }, LIMIT_MS);
const secret = key(32), token = key(24), hub = await startRemoteHub({ token, port: 0 }), base = `http://127.0.0.1:${hub.port}`;
const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, relay = startRemoteRelayAgent({ origin, secret, localBase: base, localToken: token });
let browser, code = 1;
try {
	await relay.ready; console.log("ok   the Mac is connected to the relay");
	const session = { id: "fixture", name: "Relay fixture", named: true, cwd: "/tmp/fixture", busy: false, messages: [{ id: "a1", role: "assistant", text: TEXT, timestamp: 1 }] };
	assert.equal((await fetch(`${base}/agent/fixture`, { method: "PUT", headers, body: JSON.stringify(session) })).status, 200);
	const proxy = process.env.https_proxy; browser = await chromium.launch(proxy ? { proxy: { server: proxy } } : {});
	const page = await browser.newPage({ ...devices["iPhone 13"] }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "fixture"; });
	await page.goto(`${origin}/#key=${secret}`, { timeout: 30_000 }); await page.locator("#messages").getByText(TEXT).waitFor({ timeout: 30_000 });
	assert.ok(!page.url().includes(secret), "the key stays in the address"); console.log("ok   the page opens and shows the session");
	const reached = messageReached(`${base}/agent/fixture/next`, headers, Date.now() + 30_000);
	await page.locator("#input").fill(SENT); await pause(500);
	if (await page.locator("#pkOfferNo").isVisible()) await page.locator("#pkOfferNo").click();
	await page.locator("#send").click({ timeout: 8_000 });
	assert.ok(await reached, "the message did not reach the Mac"); console.log("ok   a message from the phone reaches the Mac");
	assert.deepEqual(errors, [], "errors on the page"); code = 0;
} catch (e) { console.error(`FAIL ${e.message.split("\n")[0]}`); }
await browser?.close(); relay.stop(); clearTimeout(limit);
console.log(code ? "relay check: failed" : "relay check: works"); process.exit(code);
