// @area ui-phone @speed pr
// brook 2026-12-08: "rework the phone page's sign-in order so it works like normal apps": a fresh iPhone leads with pairing
// (QR from /rc pair, paste field); Face ID leads only once this device knows a passkey exists; a get that finds no passkey
// falls back to pairing with a plain message; right after pairing a small sheet asks "Use Face ID next time?" once, Yes
// enrols, "Not now" is remembered. iPhone layout (402px), quiet native look: icon, one action, no explanatory text.
import test from "node:test";
import assert from "node:assert/strict";
import { useBrowser, newPage } from "../../helpers/browser.mjs";
import { relay, authenticator } from "../../helpers/passkey-relay.mjs";

useBrowser();
const KEY = "k".repeat(43), iPhone = { viewport: { width: 402, height: 874 } };
const firstAction = page => page.evaluate(() => {
	const vis = [...document.querySelectorAll("#login > div > *")].filter(x => x.offsetParent && x.tagName !== "IMG").sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
	return { first: vis[0]?.id, ids: vis.map(x => x.id), text: document.getElementById("login").innerText.replace(/\n+/g, "\n").trim(), icon: !!document.querySelector("#login img[src='/icon.svg']") };
});

test("fresh device at 402px: icon, the /rc pair hint, paste field and Connect lead; Face ID is secondary", async t => {
	const base = await relay(t), page = await newPage(t, iPhone);
	await page.goto(base + "/");
	const s = await firstAction(page);
	assert.equal(s.icon, true);
	assert.deepEqual(s.ids, ["loginHelp", "token", "save", "passkeyLogin"]);
	assert.match(s.text, /^Run \/rc pair on your Mac, then paste the link\nConnect\nSign in with Face ID$/);
	const big = await page.evaluate(() => getComputedStyle(document.getElementById("save")).minHeight);
	assert.equal(big, "44px");
	await page.fill("#token", `${base}/#key=${KEY}`);
	await page.click("#save");
	assert.equal(await page.evaluate(() => localStorage.phiRelayKey), KEY);
});

test("Face ID leads once a passkey is known (local flag, or conditional mediation and the Worker's count)", async t => {
	const base = await relay(t), page = await newPage(t, iPhone);
	await page.goto(base + "/");
	await page.evaluate(() => { localStorage.phiPasskey = "1"; });
	await page.reload();
	await page.waitForFunction(() => document.querySelector("#login > div").classList.contains("pk-first"));
	assert.deepEqual((await firstAction(page)).ids, ["passkeyLogin", "pairLinkOpen"]);
	await page.click("#pairLinkOpen");
	assert.deepEqual((await firstAction(page)).ids, ["loginHelp", "token", "save", "passkeyLogin"]);

	const other = await newPage(t, iPhone);
	await other.addInitScript(() => { PublicKeyCredential.isConditionalMediationAvailable = async () => true; });
	await other.route("**/passkey/count", r => r.fulfill({ status: 200, contentType: "application/json", body: '{"count":1}' }));
	await other.goto(base + "/");
	await other.waitForFunction(() => document.querySelector("#login > div").classList.contains("pk-first"));
});

test("a Face ID get that finds no passkey falls back to the pairing view with a plain message", async t => {
	const base = await relay(t), page = await newPage(t, iPhone);
	await page.addInitScript(() => { navigator.credentials.get = async () => { throw new DOMException("no", "NotAllowedError"); }; localStorage.phiPasskey = "1"; });
	await page.goto(base + "/");
	await page.waitForSelector("#passkeyLogin:visible");
	await page.click("#passkeyLogin");
	await page.waitForFunction(() => document.getElementById("token").offsetParent);
	assert.equal(await page.textContent("#loginHelp"), "No passkey on this device yet. Pair once with the QR from your Mac.");
});

test("after pairing a bottom sheet offers Face ID once: Yes enrols, Not now is remembered", async t => {
	const base = await relay(t), page = await newPage(t, iPhone);
	const a = await authenticator(page);
	await page.goto(base + "/");
	await page.fill("#token", `${base}/#key=${KEY}`);
	await page.click("#save");
	await page.waitForSelector("#pkOffer");
	assert.equal((await page.innerText("#pkOffer")).replace(/\n+/g, "\n"), "Use Face ID next time?\nNot now\nYes");
	const box = await page.evaluate(() => { const r = document.getElementById("pkOffer").getBoundingClientRect(); return { bottom: r.bottom, width: r.width }; });
	assert.deepEqual(box, { bottom: 874, width: 402 }, "a bottom sheet");
	await page.click("#pkOfferYes");
	await page.waitForFunction(() => !document.getElementById("pkOffer"));
	const { credentials } = await a.cdp.send("WebAuthn.getCredentials", { authenticatorId: a.authenticatorId });
	assert.equal(credentials.length, 1);
	assert.equal(await page.evaluate(() => localStorage.phiPasskey), "1");
	await page.reload();
	assert.equal(await page.$("#pkOffer"), null, "enrolled: no prompt again");

	const later = await newPage(t, iPhone);
	await later.goto(`${base}/#key=${KEY}`);
	await later.click("#pkOfferNo");
	assert.equal(await later.evaluate(() => localStorage.phiPasskeyNo), "1");
	await later.reload();
	await later.waitForTimeout(300);
	assert.equal(await later.$("#pkOffer"), null, "Not now is remembered");
});
