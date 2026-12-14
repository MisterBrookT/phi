// @area relay/pins @speed commit
// brook 2026-12-07: "add passkey (WebAuthn, Face ID/Touch ID) login to the phone page so brook no longer pastes pairing links."
// The router Worker keeps the passkeys (Durable Object Passkeys): register on a paired device, sign in with a real assertion,
// get back the relay key wrapped (only the passkey's user handle can unwrap it). Challenges are single-use and short-lived;
// origin, rpId, user verification, counter and signature are checked; Settings lists and removes passkeys (with the key's proof).
import test from "node:test";
import assert from "node:assert/strict";
import { fakeAuthenticator } from "../../../../../helpers/fake-authenticator.mjs";

const ORIGIN = "https://rc.test";
const { Passkeys, passkeyRoute } = await import("../../../../../../plugins/remote/transports/cloudflare/worker/router/passkeys.ts");

function memoryState() {
	const m = new Map();
	return { storage: {
		get: async k => structuredClone(m.get(k)), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async k => m.delete(k),
		list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)])),
	} };
}
function env(now = { t: 1_000_000 }) {
	const obj = new Passkeys(memoryState(), {}, () => now.t);
	return { now, PASSKEYS: { idFromName: n => n, get: () => ({ fetch: r => obj.fetch(r) }) } };
}
const post = (e, path, body, origin = ORIGIN) => passkeyRoute(new Request(ORIGIN + path, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) }), e);
const json = async r => ({ status: r.status, body: await r.json() });
const proof = "a".repeat(64);
async function enrol(e, auth, extra = {}) {
	const { body: { challenge } } = await json(await post(e, "/passkey/options", { kind: "register" }));
	return json(await post(e, "/passkey/register", { proof, name: "iPhone", wrapped: "WRAPPED", response: await auth.create(challenge), ...extra }));
}
async function login(e, auth, opts) {
	const { body: { challenge } } = await json(await post(e, "/passkey/options", { kind: "login" }));
	return json(await post(e, "/passkey/login", { response: await auth.get(challenge, opts) }));
}

test("register then sign in: a real P-256 assertion gets the wrapped key back", async () => {
	const e = env(), auth = await fakeAuthenticator({ rpId: "rc.test", origin: ORIGIN });
	const opts = await json(await post(e, "/passkey/options", { kind: "login" }));
	assert.equal(opts.body.rpId, "rc.test");
	assert.match(opts.body.challenge, /^[A-Za-z0-9_-]{43}$/);
	assert.equal((await enrol(e, auth)).status, 200);
	assert.deepEqual(await login(e, auth), { status: 200, body: { wrapped: "WRAPPED" } });
});

test("a challenge works once; an old one has expired; a replayed assertion is refused", async () => {
	const e = env(), auth = await fakeAuthenticator({ rpId: "rc.test", origin: ORIGIN });
	await enrol(e, auth);
	const { body: { challenge } } = await json(await post(e, "/passkey/options", { kind: "login" }));
	const response = await auth.get(challenge);
	assert.equal((await post(e, "/passkey/login", { response })).status, 200);
	assert.equal((await post(e, "/passkey/login", { response })).status, 403, "replay");
	const late = await json(await post(e, "/passkey/options", { kind: "login" }));
	e.now.t += 6 * 60_000;
	assert.equal((await post(e, "/passkey/login", { response: await auth.get(late.body.challenge) })).status, 403, "expired");
	const reg = await json(await post(e, "/passkey/options", { kind: "register" }));
	assert.equal((await post(e, "/passkey/login", { response: await auth.get(reg.body.challenge) })).status, 403, "a register challenge cannot sign in");
});

test("wrong origin, wrong rpId, no Face ID, a forged signature or an unknown passkey are refused", async () => {
	const e = env(), auth = await fakeAuthenticator({ rpId: "rc.test", origin: ORIGIN });
	await enrol(e, auth);
	assert.equal((await login(e, auth, { o: "https://evil.test" })).status, 403, "clientData origin");
	const other = await fakeAuthenticator({ rpId: "evil.test", origin: ORIGIN });
	assert.equal((await enrol(e, other)).status, 403, "rpId hash at register");
	assert.equal((await login(e, auth, { flags: 0x01 })).status, 403, "user not verified");
	const stranger = await fakeAuthenticator({ rpId: "rc.test", origin: ORIGIN });
	assert.equal((await login(e, stranger)).status, 403, "unknown credential");
	const { body: { challenge } } = await json(await post(e, "/passkey/options", { kind: "login" }));
	const r = await auth.get(challenge), sig = Buffer.from(r.signature, "base64url"); sig[sig.length - 1] ^= 1;
	assert.equal((await post(e, "/passkey/login", { response: { ...r, signature: sig.toString("base64url") } })).status, 403, "bad signature");
	assert.equal((await post(e, "/passkey/options", { kind: "login" }, "https://evil.test")).status, 403, "request Origin header");
});

test("a counter that goes backwards is refused (a cloned key); iCloud's constant 0 is fine", async () => {
	const e = env(), auth = await fakeAuthenticator({ rpId: "rc.test", origin: ORIGIN });
	await enrol(e, auth);
	assert.equal((await login(e, auth)).status, 200, "0 then 0");
	auth.setCounter(5); assert.equal((await login(e, auth)).status, 200);
	auth.setCounter(5); assert.equal((await login(e, auth)).status, 403, "same counter again");
	auth.setCounter(3); assert.equal((await login(e, auth)).status, 403, "lower counter");
});

test("Settings lists and removes passkeys only with the pairing key's proof; a removed passkey cannot sign in", async () => {
	const e = env(), auth = await fakeAuthenticator({ rpId: "rc.test", origin: ORIGIN });
	await enrol(e, auth);
	const list = await json(await post(e, "/passkey/list", { proof }));
	assert.deepEqual(list.body.map(p => [p.id, p.name]), [[auth.id, "iPhone"]]);
	assert.ok(!JSON.stringify(list.body).includes("WRAPPED"), "the list never carries the wrapped key");
	assert.deepEqual((await json(await post(e, "/passkey/list", { proof: "b".repeat(64) }))).body, [], "another proof sees nothing");
	assert.equal((await post(e, "/passkey/remove", { proof: "b".repeat(64), id: auth.id })).status, 404);
	assert.equal((await post(e, "/passkey/remove", { proof, id: auth.id })).status, 200);
	assert.equal((await login(e, auth)).status, 403);
	assert.equal((await post(e, "/passkey/register", { proof: "short", name: "x", wrapped: "w", response: {} })).status, 400);
});

// brook 2026-12-08: "sign-in order like normal apps": a fresh page asks how many passkeys exist (no ids, no names) to decide
// whether Face ID leads.
test("count says how many passkeys the relay has, nothing more", async () => {
	const e = env();
	assert.deepEqual(await json(await post(e, "/passkey/count", {})), { status: 200, body: { count: 0 } });
	await enrol(e, await fakeAuthenticator({ rpId: "rc.test", origin: ORIGIN }));
	assert.deepEqual(await json(await post(e, "/passkey/count", {})), { status: 200, body: { count: 1 } });
});
