// Addresses of pages on the Mac: https://<port>-pi.<domain>. Router and slot ask here before anything else, so such a host
// never serves Phi, the pairing page, a passkey or /slots. Two vars switch it on, both or nothing (absent = off):
//   PORT_PAGES = "https://*-pi.<domain>"   PHI_ORIGIN = "https://<phi's own host>"
import { LINK, WORKER, portWorker, startPage } from "../../../../web/port-page.ts";
import { pagesOf, portHost, type PageVars } from "./port-name.ts";

/** The answer for a port host, or undefined when the request is not for one. `room` joins a page to its ticket's room. */
export function portAnswer(request: Request, env: PageVars, room: (id: string) => Response | Promise<Response>): Response | Promise<Response> | undefined {
	const url = new URL(request.url), port = portHost(url, env);
	if (port === undefined) return undefined;
	const text = (status: number, body: string, headers: Record<string, string> = {}) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", ...headers } });
	if (!port) return text(404, "Not found");
	const { phi } = pagesOf(env)!, id = url.pathname.startsWith(LINK) ? /^([a-f0-9]{64})\/phone$/.exec(url.pathname.slice(LINK.length))?.[1] : undefined;
	if (id) {
		if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return text(426, "WebSocket required");
		return request.headers.get("origin") === url.origin ? room(id) : text(403, "Wrong origin");
	}
	if (url.pathname === WORKER) return text(200, portWorker(phi), { "content-type": "text/javascript; charset=utf-8", "service-worker-allowed": "/" });
	// Only a page gets the start page; a script or picture asked for without the worker gets nothing. (Older Safari sends no sec-fetch-dest.)
	if (request.method !== "GET" || !/^(document|iframe|frame|)$/.test(request.headers.get("sec-fetch-dest") ?? "")) return text(404, "Not found");
	const nonce = crypto.randomUUID().replace(/-/g, "");
	return text(200, startPage(phi, nonce), { "content-type": "text/html; charset=utf-8", "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' ${phi}`, "referrer-policy": "same-origin" });
}
