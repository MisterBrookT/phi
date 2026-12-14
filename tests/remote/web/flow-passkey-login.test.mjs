// @area ui-phone @speed pr
// brook 2026-12-07: "add passkey (WebAuthn, Face ID/Touch ID) login to the phone page so brook no longer pastes pairing links."
// Real Chromium with a virtual platform authenticator (user verification on, resident keys) against the real relay page and
// the real router Passkeys object. A paired page adds a passkey in Settings; a second, empty context (the Home Screen app's
// own storage, or another Apple device) gets the same credential copied in (iCloud Keychain sync) and signs in with one
// tap on "Sign in with Face ID", ending with the same relay key; a removed passkey no longer signs in.
import test from "node:test";
import assert from "node:assert/strict";
import { useBrowser, newPage } from "../../helpers/browser.mjs";
import { relay, authenticator } from "../../helpers/passkey-relay.mjs";

const browser = useBrowser();
const KEY = "k".repeat(43);

const loginState = page => page.evaluate(() => ({ shown: !document.getElementById("login").hidden, key: localStorage.phiRelayKey || "" }));

test("add a passkey on a paired page; a fresh context with the synced passkey signs in with one tap; removal ends it", async t => {
	const base = await relay(t);
	const phone = await newPage(t, { viewport: { width: 402, height: 874 } });
	const a = await authenticator(phone);
	await phone.goto(`${base}/#key=${KEY}`);
	await phone.click("#pkOfferNo");
	await phone.evaluate(() => showAppearance());
	await phone.click("#passkeyAdd");
	await phone.waitForSelector("#passkeyRows [data-passkey-remove]");
	assert.match(await phone.textContent("#passkeyRows"), /iPhone/);
	const { credentials } = await a.cdp.send("WebAuthn.getCredentials", { authenticatorId: a.authenticatorId });
	assert.equal(credentials.length, 1); assert.equal(credentials[0].isResidentCredential, true, "a discoverable passkey (syncs, no username)");

	// The Home Screen app: its own empty storage, the same passkey through iCloud Keychain.
	const app = await newPage(t, { viewport: { width: 402, height: 874 } });
	const b = await authenticator(app);
	await b.cdp.send("WebAuthn.addCredential", { authenticatorId: b.authenticatorId, credential: credentials[0] });
	await app.goto(base + "/");
	assert.equal((await loginState(app)).shown, true);
	await app.click("#passkeyLogin");
	await app.waitForFunction(() => document.getElementById("login").hidden);
	assert.deepEqual(await loginState(app), { shown: false, key: KEY }, "same relay key as pairing gives");
	assert.equal(await app.evaluate(() => phiKeyGet()), KEY, "the service worker's copy too");

	phone.on("dialog", d => d.accept());
	await phone.click("#passkeyRows [data-passkey-remove]");
	await phone.waitForFunction(() => !document.querySelector("#passkeyRows [data-passkey-remove]"));
	await app.evaluate(() => logout());
	await app.click("#passkeyLogin");
	await app.waitForFunction(() => /passkey/i.test(document.getElementById("loginHelp").textContent) && document.getElementById("token").offsetParent);
	assert.equal((await loginState(app)).key, "");
});
