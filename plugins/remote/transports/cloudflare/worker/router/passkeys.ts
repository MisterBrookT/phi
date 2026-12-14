// Passkey sign-in (brook 12-07: "Face ID instead of pasting pairing links"). Lives in the router: one store for both slots,
// on the relay's own domain (rpId), which never changes with a deploy. A small WebAuthn verifier we own (ES256 only: what
// iCloud Keychain passkeys use); no attestation is checked (fmt "none").
//
// The relay stays end-to-end: the Worker never sees the relay key. At enrol the page wraps the key with AES-GCM under a
// random user handle that lives only inside the passkey (synced by iCloud Keychain); the Worker stores the wrapped blob and
// hands it back after a good assertion, and the page unwraps it with the userHandle the assertion returns. A list/remove
// needs `proof` = SHA-256("passkey:" + relay key), so only a paired page sees its passkeys.
const CHALLENGE_MS = 5 * 60_000;
const subtle = crypto.subtle;
const enc = (s: string) => new TextEncoder().encode(s);
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: unknown) => { if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) throw Error("bad base64url"); return Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), c => c.charCodeAt(0)); };
const sha256 = async (b: Uint8Array) => new Uint8Array(await subtle.digest("SHA-256", b));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Minimal CBOR reader (major types 0-5, enough for attestationObject and a COSE key). Returns [value, next offset]. */
function cbor(b: Uint8Array, i = 0): [any, number] {
	const head = b[i++], major = head >> 5, info = head & 31;
	let n: number;
	if (info < 24) n = info; else if (info === 24) n = b[i++]; else if (info === 25) { n = b[i] << 8 | b[i + 1]; i += 2; } else if (info === 26) { n = (b[i] << 24 >>> 0) + (b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]); i += 4; } else throw Error("cbor");
	if (major === 0) return [n, i];
	if (major === 1) return [-1 - n, i];
	if (major === 2) return [b.slice(i, i + n), i + n];
	if (major === 3) return [new TextDecoder().decode(b.slice(i, i + n)), i + n];
	if (major === 4) { const a = []; for (let k = 0; k < n; k++) { const [v, j] = cbor(b, i); a.push(v); i = j; } return [a, i]; }
	if (major === 5) { const m = new Map(); for (let k = 0; k < n; k++) { const [key, j] = cbor(b, i); const [v, j2] = cbor(b, j); m.set(key, v); i = j2; } return [m, i]; }
	throw Error("cbor");
}
/** ASN.1 DER ECDSA signature -> raw r||s (WebCrypto wants raw). */
function rawSig(der: Uint8Array): Uint8Array {
	if (der[0] !== 0x30) throw Error("sig");
	let i = 2; const part = () => { if (der[i++] !== 2) throw Error("sig"); const len = der[i++]; let v = der.slice(i, i + len); i += len; while (v.length > 32 && v[0] === 0) v = v.slice(1); const out = new Uint8Array(32); out.set(v, 32 - v.length); return out; };
	const r = part(), s = part(); const out = new Uint8Array(64); out.set(r); out.set(s, 32); return out;
}
/** authenticatorData: rpIdHash(32) flags(1) counter(4) [aaguid(16) credIdLen(2) credId cosePublicKey]. */
function parseAuthData(a: Uint8Array) {
	if (a.length < 37) throw Error("authData");
	const flags = a[32], counter = ((a[33] << 24) >>> 0) + (a[34] << 16 | a[35] << 8 | a[36]);
	const out: { rpIdHash: Uint8Array; up: boolean; uv: boolean; counter: number; credId?: Uint8Array; cose?: Map<number, any> } = { rpIdHash: a.slice(0, 32), up: !!(flags & 1), uv: !!(flags & 4), counter };
	if (flags & 0x40) { const len = a[53] << 8 | a[54]; out.credId = a.slice(55, 55 + len); out.cose = cbor(a, 55 + len)[0]; }
	return out;
}
async function checkClient(clientDataJSON: Uint8Array, type: string, challenge: string, origin: string) {
	const c = JSON.parse(new TextDecoder().decode(clientDataJSON));
	return c.type === type && c.challenge === challenge && c.origin === origin && !c.crossOrigin;
}

type Stored = { id: string; name: string; jwk: JsonWebKey; counter: number; proof: string; wrapped: string; added: number; used?: number };
type Body = Record<string, any>;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const no = (error: string, status = 403) => reply({ error }, status);
const okProof = (p: unknown): p is string => typeof p === "string" && /^[a-f0-9]{64}$/.test(p);

const parseClient = (r: any) => { const raw = unb64u(r?.clientDataJSON); return { raw, cd: JSON.parse(new TextDecoder().decode(raw)) }; };
const rpOk = async (a: ReturnType<typeof parseAuthData>, rpId: string) => same(a.rpIdHash, await sha256(enc(rpId))) && a.up && a.uv;
type Ctx = { s: any; body: Body; origin: string; rpId: string };

/** Durable Object holding passkeys ("pk:<credId>") and open challenges ("ch:<challenge>"). One instance ("all"). */
export class Passkeys {
	private state: any; private now: () => number;
	constructor(state: any, _env?: unknown, now: () => number = Date.now) { this.state = state; this.now = now; }
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		let body: Body; try { body = await request.json() as Body; } catch { return no("bad json", 400); }
		const route = ({ "/passkey/options": this.options, "/passkey/register": this.register, "/passkey/login": this.login, "/passkey/list": this.list, "/passkey/remove": this.remove, "/passkey/count": this.count } as Record<string, (c: Ctx) => Promise<Response>>)[url.pathname];
		if (!route) return no("not found", 404);
		try { return await route.call(this, { s: this.state.storage, body, origin: url.origin, rpId: url.hostname }); } catch { return no("bad request", 400); }
	}
	/** Single use: the challenge is deleted on first sight, and only counts when of this kind and under 5 min old. */
	private async take(s: any, challenge: string, kind: string) {
		const c = await s.get("ch:" + challenge); if (!c) return false;
		await s.delete("ch:" + challenge);
		return c.kind === kind && this.now() - c.at <= CHALLENGE_MS;
	}
	private async options({ s, body, rpId }: Ctx) {
		if (body.kind !== "login" && body.kind !== "register") return no("kind", 400);
		for (const [k, v] of await s.list({ prefix: "ch:" })) if (this.now() - (v as any).at > CHALLENGE_MS) await s.delete(k);
		const challenge = b64u(crypto.getRandomValues(new Uint8Array(32)));
		await s.put("ch:" + challenge, { kind: body.kind, at: this.now() });
		return reply({ challenge, rpId, timeout: CHALLENGE_MS });
	}
	private async register({ s, body, origin, rpId }: Ctx) {
		if (!okProof(body.proof) || typeof body.wrapped !== "string" || body.wrapped.length > 1000 || !body.response) return no("bad request", 400);
		const { raw, cd } = parseClient(body.response);
		if (!await this.take(s, cd.challenge, "register") || !await checkClient(raw, "webauthn.create", cd.challenge, origin)) return no("challenge or origin");
		const att = cbor(unb64u(body.response.attestationObject))[0] as Map<string, any>, a = parseAuthData(att.get("authData"));
		if (!await rpOk(a, rpId)) return no("rpId or user verification");
		const cose = a.cose; if (!a.credId || !cose || cose.get(1) !== 2 || cose.get(3) !== -7 || cose.get(-1) !== 1) return no("only ES256 passkeys");
		const jwk = { kty: "EC", crv: "P-256", x: b64u(cose.get(-2)), y: b64u(cose.get(-3)), ext: true };
		await subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
		const id = b64u(a.credId);
		await s.put("pk:" + id, { id, name: String(body.name ?? "passkey").slice(0, 60), jwk, counter: a.counter, proof: body.proof, wrapped: body.wrapped, added: this.now() } satisfies Stored);
		return reply({ id });
	}
	private async login({ s, body, origin, rpId }: Ctx) {
		const r = body.response; if (!r) return no("bad request", 400);
		const { raw, cd } = parseClient(r);
		if (!await this.take(s, cd.challenge, "login") || !await checkClient(raw, "webauthn.get", cd.challenge, origin)) return no("challenge or origin");
		const pk = await s.get("pk:" + r.id) as Stored | undefined; if (!pk) return no("unknown passkey");
		const authData = unb64u(r.authenticatorData), a = parseAuthData(authData);
		if (!await rpOk(a, rpId)) return no("rpId or user verification");
		const key = await subtle.importKey("jwk", pk.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
		const signed = new Uint8Array(authData.length + 32); signed.set(authData); signed.set(await sha256(raw), authData.length);
		if (!await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, rawSig(unb64u(r.signature)), signed)) return no("signature");
		// Counter: 0 forever is allowed (synced passkeys); otherwise it must grow (a lower or equal one = a cloned key).
		if ((a.counter || pk.counter) && a.counter <= pk.counter) return no("counter");
		await s.put("pk:" + pk.id, { ...pk, counter: a.counter, used: this.now() });
		return reply({ wrapped: pk.wrapped });
	}
	private async list({ s, body }: Ctx) {
		if (!okProof(body.proof)) return no("bad request", 400);
		return reply([...(await s.list({ prefix: "pk:" })).values()].filter((p: Stored) => p.proof === body.proof).map((p: Stored) => ({ id: p.id, name: p.name, added: p.added, used: p.used ?? null })));
	}
	/** How many passkeys this relay has (no ids, no names): lets a fresh page decide whether Face ID leads. */
	private async count({ s }: Ctx) {
		return reply({ count: (await s.list({ prefix: "pk:" })).size });
	}
	private async remove({ s, body }: Ctx) {
		if (!okProof(body.proof)) return no("bad request", 400);
		const pk = await s.get("pk:" + body.id) as Stored | undefined;
		if (!pk || pk.proof !== body.proof) return no("not found", 404);
		await s.delete("pk:" + pk.id);
		return reply({ ok: true });
	}
}

/** Router side: /passkey/* POSTs from the relay's own page go to the one Passkeys object; anything else is refused. */
export function passkeyRoute(request: Request, env: any): Promise<Response> | Response {
	const url = new URL(request.url);
	if (request.method !== "POST") return no("POST only", 405);
	if (request.headers.get("origin") !== url.origin) return no("wrong origin");
	return env.PASSKEYS.get(env.PASSKEYS.idFromName("all")).fetch(request);
}
