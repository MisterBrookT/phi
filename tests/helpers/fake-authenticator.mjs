// A software WebAuthn authenticator for tests: a real P-256 key, real authenticator data, real ES256 (DER) signatures.
// It mimics an iCloud Keychain passkey (user present + verified, counter 0 unless told otherwise).
import { webcrypto } from "node:crypto";

const subtle = webcrypto.subtle;
export const b64u = b => Buffer.from(b).toString("base64url");
const sha256 = async b => new Uint8Array(await subtle.digest("SHA-256", b));
const enc = s => new TextEncoder().encode(s);

// Minimal CBOR writer: maps with small int keys, ints, byte strings, text.
function cborHead(major, n) { if (n < 24) return [major << 5 | n]; if (n < 256) return [major << 5 | 24, n]; return [major << 5 | 25, n >> 8, n & 255]; }
function cbor(v) {
	if (typeof v === "number") return Uint8Array.from(v >= 0 ? cborHead(0, v) : cborHead(1, -1 - v));
	if (typeof v === "string") { const b = enc(v); return Uint8Array.from([...cborHead(3, b.length), ...b]); }
	if (v instanceof Uint8Array) return Uint8Array.from([...cborHead(2, v.length), ...v]);
	const entries = v instanceof Map ? [...v] : Object.entries(v);
	return Uint8Array.from([...cborHead(5, entries.length), ...entries.flatMap(([k, x]) => [...cbor(k), ...cbor(x)])]);
}
function der(raw) {
	const int = b => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); return b[0] & 0x80 ? [0, ...b] : [...b]; };
	const r = int(raw.slice(0, 32)), s = int(raw.slice(32));
	return Uint8Array.from([0x30, r.length + s.length + 4, 2, r.length, ...r, 2, s.length, ...s]);
}

export async function fakeAuthenticator({ rpId, origin }) {
	const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
	const jwk = await subtle.exportKey("jwk", pair.publicKey);
	const credId = webcrypto.getRandomValues(new Uint8Array(16));
	let counter = 0;
	const authData = async (flags, extra = new Uint8Array()) => {
		const c = [counter >>> 24, counter >> 16 & 255, counter >> 8 & 255, counter & 255];
		return Uint8Array.from([...await sha256(enc(rpId)), flags, ...c, ...extra]);
	};
	const client = (type, challenge, o = origin) => enc(JSON.stringify({ type, challenge, origin: o, crossOrigin: false }));
	return {
		id: b64u(credId),
		setCounter(n) { counter = n; },
		/** navigator.credentials.create: what the page sends to /passkey/register. */
		async create(challenge, { o = origin, flags = 0x45 } = {}) {
			const cose = cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]));
			const attested = Uint8Array.from([...new Uint8Array(16), 0, credId.length, ...credId, ...cose]);
			const attestationObject = cbor(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", await authData(flags, attested)]]));
			return { id: b64u(credId), clientDataJSON: b64u(client("webauthn.create", challenge, o)), attestationObject: b64u(attestationObject) };
		},
		/** navigator.credentials.get: what the page sends to /passkey/login. */
		async get(challenge, { o = origin, flags = 0x05 } = {}) {
			const cd = client("webauthn.get", challenge, o), ad = await authData(flags);
			const raw = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, Uint8Array.from([...ad, ...await sha256(cd)])));
			return { id: b64u(credId), clientDataJSON: b64u(cd), authenticatorData: b64u(ad), signature: b64u(der(raw)) };
		},
	};
}
