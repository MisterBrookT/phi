import { matchPageRoute } from "../api/session-routes.ts";
// Links and files on the page, by URL (not tied to a session): GET /api/frame-check (today's web pane), and for the new page's
// web and file tabs (brook 12-12, docs/page-plugins.md) GET /api/web-open and GET /api/preview.
// web-open: a Mac localhost link is granted to the pin proxy (read-only, a day, like a session's link: pin-proxy.ts) and opens
// through /pin/<port>/; any other link gets the frame check (X-Frame-Options, CSP frame-ancestors), so the page picks frame or reader.
// preview: the same previews as a session's files (preview/core.ts), for any allowed path under home.
import { frameCheck } from "../preview/remote-frame.ts";
import { AUTO_LINK_HOURS } from "./pin-proxy.ts";
import { servePreview } from "../preview/core.ts";
import { clampWidth } from "../preview/shared.ts";
import { renderRemoteMarkdown } from "../session/remote-markdown.ts";

export interface PageRouteOptions { hubPort: number; home?: string; memoryRoot?: string }

/** The port of a Mac localhost link (http, localhost or 127.0.0.1, not a system port), else 0. */
function localPort(url: string): number {
	let u: URL; try { u = new URL(url); } catch { return 0; }
	const port = u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname) ? Number(u.port) : 0;
	return port >= 1024 && port <= 65535 ? port : 0;
}

export function pageRoutes() {
	const granted = new Map<number, number>();
	/** Ports of Mac localhost links opened as web tabs, still inside the day. */
	const ports = (now = Date.now()) => [...granted].filter(([, at]) => now - at < AUTO_LINK_HOURS * 3600_000).map(([p]) => p);
	async function route(method: string, path: string, q: URLSearchParams, o: PageRouteOptions): Promise<{ status: number; body: unknown } | undefined> {
		if (method !== "GET") return undefined;
		if (matchPageRoute("getFrameCheck", method, path)) return { status: 200, body: await frameCheck(q.get("url") ?? "") };
		if (matchPageRoute("getWebOpen", method, path)) {
			const target = q.get("url") ?? "", port = localPort(target);
			if (port && port !== o.hubPort) { granted.set(port, Date.now()); return { status: 200, body: { ok: true, pin: port } }; }
			return { status: 200, body: await frameCheck(target) };
		}
		if (matchPageRoute("getPreview", method, path)) {
			const roots = { home: o.home, hubRoot: o.memoryRoot }, page = Number(q.get("page"));
			return servePreview(q, { roots, width: clampWidth(q.get("width")), page: Number.isInteger(page) && page > 0 ? page : undefined,
				markdown: (text, dir) => renderRemoteMarkdown(text, { home: o.home, hubRoot: o.memoryRoot, dirs: [dir] }) });
		}
		return undefined;
	}
	return { route, ports };
}
