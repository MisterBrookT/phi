// The real relay page and the real router Passkeys object behind a local server, plus a Chromium virtual platform
// authenticator, for phone-page passkey tests.
import { createServer } from "node:http";
import { relayPage } from "../../plugins/remote/transports/cloudflare/worker/src/build-id.ts";
import { Passkeys, passkeyRoute } from "../../plugins/remote/transports/cloudflare/worker/router/passkeys.ts";

export async function relay(t) {
	const m = new Map();
	const storage = { get: async k => structuredClone(m.get(k)), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async k => m.delete(k), list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix))) };
	const obj = new Passkeys({ storage }), env = { PASSKEYS: { idFromName: n => n, get: () => obj } };
	const html = relayPage();
	const srv = createServer(async (req, res) => {
		const url = new URL(req.url, "http://localhost");
		if (url.pathname === "/") { res.writeHead(200, { "content-type": "text/html" }); return res.end(html); }
		if (url.pathname.startsWith("/passkey/")) {
			let body = ""; for await (const c of req) body += c;
			const r = await passkeyRoute(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: { origin: req.headers.origin ?? "", "content-type": "application/json" }, body: req.method === "POST" ? body : undefined }), env);
			res.writeHead(r.status, { "content-type": "application/json" }); return res.end(await r.text());
		}
		res.writeHead(404); res.end();
	});
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	t.after(() => srv.close());
	return `http://localhost:${srv.address().port}`;
}
export async function authenticator(page) {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send("WebAuthn.enable");
	const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
	return { cdp, authenticatorId };
}
