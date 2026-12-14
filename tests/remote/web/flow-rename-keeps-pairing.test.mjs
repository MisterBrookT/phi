// @area ui-phone @speed pr
// brook 2026-12-07: "phone pairing was lost by the rename ... a one-time migration in the page and the service worker. If the new
// key is missing, read the old one (localStorage and IndexedDB), copy it to the new name, then delete the old."
// A phone paired before the rename (only old-prefix storage) loads the relay page and stays paired: the key, token, session
// and caches move to the phi names, the old IndexedDB database is copied and deleted. The old prefix is built from parts.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { useBrowser, newPage } from "../../helpers/browser.mjs";
import { relayPage } from "../../../plugins/remote/transports/cloudflare/worker/src/build-id.ts";

const browser = useBrowser();
const OLD = "p" + "ix";

test("a phone with only old-name storage stays paired after load", async t => {
	const html = relayPage();
	const srv = createServer((req, res) => {
		if (req.url === "/blank") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<!doctype html>"); }
		if (req.url === "/") { res.writeHead(200, { "content-type": "text/html" }); return res.end(html); }
		res.writeHead(404); res.end();
	});
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	t.after(() => srv.close());
	const base = `http://127.0.0.1:${srv.address().port}`, key = "k".repeat(43);
	const page = await newPage(t, { viewport: { width: 402, height: 874 } });
	await page.goto(base + "/blank");
	await page.evaluate(async ({ OLD, key }) => {
		localStorage[OLD + "RelayKey"] = key; localStorage[OLD + "RemoteSession"] = "s1"; localStorage[OLD + "SIdx"] = "[]";
		await new Promise((ok, bad) => { const r = indexedDB.open(OLD + "-relay", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv");
			r.onsuccess = () => { const t = r.result.transaction("kv", "readwrite"); t.objectStore("kv").put(key, "key"); t.oncomplete = () => { r.result.close(); ok(); }; }; r.onerror = bad; });
	}, { OLD, key });
	await page.goto(base + "/");
	await page.waitForFunction(() => document.getElementById("login")?.hidden === true, null, { timeout: 5000 });
	await page.waitForFunction(OLD => indexedDB.databases().then(d => !d.some(x => x.name === OLD + "-relay")), OLD, { timeout: 5000, polling: 100 });
	const after = await page.evaluate(async OLD => ({
		keys: Object.keys(localStorage).filter(k => k.startsWith(OLD)),
		relay: localStorage.phiRelayKey, session: localStorage.phiRemoteSession,
		idb: await phiKeyGet(),
	}), OLD);
	assert.deepEqual(after, { keys: [], relay: key, session: "s1", idb: key });
});
