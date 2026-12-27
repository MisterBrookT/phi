// @area relay/pins @speed commit
// brook 12-27 (a separate address for Mac pages): "a port address never serves Phi, the pairing page or the passkey page";
// "off = today's behaviour". Rules, through the router and a slot as they are deployed:
// - a port host answers its start page, its worker and its rooms, and nothing else, whatever the path;
// - its rooms take a page of that same host only, and never a Mac's socket;
// - only Phi (and the page itself) may frame it; a host of the pattern that names no port gets a plain 404;
// - every other name answers word for word as it did without the vars;
// - without both vars there are no such hosts, and /slots says what it always said.
import assert from "node:assert/strict";
import test from "node:test";
import router from "../../../../../../plugins/remote/transports/cloudflare/worker/router/index.ts";
import worker from "../../../../../../plugins/remote/transports/cloudflare/worker/src/index.ts";

const ON = { PORT_PAGES: "https://*-pi.example.com", PHI_ORIGIN: "https://rc.example.com" }, room = "a".repeat(64);
function relay(vars) {
	const slot = name => ({ fetch: q => worker.fetch(q, { ...vars, PHI_SLOT: name, ROOMS: { idFromName: n => n, get: n => ({ fetch: () => new Response(`${name} ${n}`) }) } }) });
	const env = { ...vars, LIVE: { get: async () => "blue" }, BLUE: slot("blue"), GREEN: slot("green"), PASSKEYS: { idFromName: n => n, get: () => ({ fetch: async () => new Response("passkey") }) } };
	return (url, headers = {}, method = "GET") => router.fetch(new Request(url, { headers, method }), env);
}
const PHI = /remoteRelayMode|Pairing link|PHI_BUILD|passkey/;

test("a port host serves the start page and its worker, never anything of Phi", async () => {
	const get = relay(ON), at = "https://3000-pi.example.com";
	for (const path of ["/", "/v1/", "/v2/", "/version", "/slots", "/passkey/count", "/pin/3000/", "/phi-frame", "/manifest.webmanifest", "/sw.js", "/.phi/open", "/?slot=green"]) {
		const r = await get(at + path, { "sec-fetch-dest": "iframe" }), body = await r.text();
		assert.equal(r.status, 200, path); assert.match(body, /Opening this page/, path); assert.doesNotMatch(body, PHI, path);
		assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'self' https:\/\/rc\.example\.com$/);
		assert.equal((await get(at + path, { "sec-fetch-dest": "empty" })).status, 404, `${path} asked for by a script`);
	}
	assert.equal((await get(at + "/passkey/count", {}, "POST")).status, 404);
	const sw = await get(at + "/.phi/sw.js", { "sec-fetch-dest": "serviceworker" });
	assert.equal(sw.headers.get("service-worker-allowed"), "/"); assert.doesNotMatch(await sw.text(), PHI);
});
test("its rooms: a page of the same host only, never a Mac's socket", async () => {
	const get = relay(ON), at = "https://3000-pi.example.com", up = { upgrade: "websocket" };
	assert.equal(await (await get(`${at}/.phi/socket/${room}/phone`, { ...up, origin: at })).text(), `blue ${room}:apac`);
	assert.equal((await get(`${at}/.phi/socket/${room}/phone`, { ...up, origin: "https://3390-pi.example.com" })).status, 403);
	assert.equal((await get(`https://rc.example.com/socket/${room}/phone`, { ...up, origin: at })).status, 403, "nor may it join Phi's rooms");
	for (const path of [`/.phi/socket/${room}/agent`, `/socket/${room}/agent`, `/socket/${room}/phone`]) assert.doesNotMatch(await (await get(at + path, { ...up, origin: at })).text(), /apac/, path);
});
test("a host of the pattern that names no port gets nothing; Phi's own host is as before", async () => {
	const get = relay(ON);
	for (const name of ["abc", "80", "99999", "03000", "rc.3000", ""]) for (const path of ["/", "/passkey/count", "/slots"]) assert.equal((await get(`https://${name}-pi.example.com${path}`)).status, 404, name + path);
	const off = relay({});
	for (const at of ["https://rc.example.com", "https://www.example.com", "https://my-pi.other.com", "https://3000.example.com", "https://3000-pi.sub.example.com", "https://x-pi.example.com.evil.com"]) for (const path of ["/", "/version", "/sw.js", "/pin/3000/", "/passkey/count", "/nothing"]) {
		const say = async r => [r.status, (await r.text()).replace(/nonce="[^"]*"/g, ""), [...r.headers].filter(([k]) => k !== "content-security-policy")];
		assert.deepEqual(await say(await get(at + path)), await say(await off(at + path)), at + path);
	}
	assert.deepEqual(await (await get("https://rc.example.com/slots")).json(), { live: "blue", slots: ["blue", "green"], pages: ON.PORT_PAGES });
});
test("off without both vars: no such hosts, and /slots word for word as before", async () => {
	for (const vars of [{}, { PORT_PAGES: ON.PORT_PAGES }, { PHI_ORIGIN: ON.PHI_ORIGIN }]) {
		const get = relay(vars);
		assert.equal(await (await get("https://rc.example.com/slots")).text(), '{"live":"blue","slots":["blue","green"]}');
		assert.match(await (await get("https://3000-pi.example.com/")).text(), /remoteRelayMode/);
	}
});
