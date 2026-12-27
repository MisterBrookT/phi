// The Mac's end of WebSockets a phone page opens to a port on the Mac (hub/port-door.ts), carried in relay frames:
// port-open {sid, port, path, protocols}, port-data {sid, n, b, t, more}, port-close {sid, code}. A message is bytes in
// base64 (t: it was text), cut into pieces under the relay's frame cap (more: another piece follows). n counts the
// Mac's frames, because the page decrypts them side by side and must put them back in order; a close without n ends at once.
// The relay does not say when a phone is gone, so the page names its open sockets every 20 s (port-alive {sids}); one
// not named for QUIET ends here, or a sleeping iPad would keep VS Code running for ever.
import { quietly } from "../../../core/stale.ts";
import { singleInterval } from "../../../core/single-timer.ts";

const PIECE = 700_000, MOST = 32, QUIET = 90_000;
interface Link { ws: WebSocket; n: number; parts: Buffer[]; wait: (() => void)[]; heard: number }
export interface PortFrame { kind?: string; sid?: unknown; sids?: unknown; port?: unknown; path?: unknown; protocols?: unknown; b?: unknown; t?: unknown; more?: unknown }

export function relayPorts(o: { base: string; token: string; send: (message: unknown) => void; quietMs?: number }) {
	const links = new Map<string, Link>(), quietMs = o.quietMs ?? QUIET;
	let watch: ReturnType<typeof setInterval> | undefined;
	const drop = (sid: string) => { const l = links.get(sid); links.delete(sid); try { l?.ws.close(); } catch { /* already gone */ } if (!links.size) { clearInterval(watch); watch = undefined; } };
	const refuse = (sid: string) => o.send({ kind: "port-close", sid, code: 1006 });

	const open = (sid: string, m: PortFrame) => {
		const port = Number(m.port), protocols = (Array.isArray(m.protocols) ? m.protocols : []).filter((p: unknown): p is string => typeof p === "string").slice(0, 8);
		if (!sid || !Number.isInteger(port) || typeof m.path !== "string" || links.size >= MOST) return refuse(sid);
		const ws = new WebSocket(`${o.base.replace(/^http/, "ws")}/api/port/${port}/ws?path=${encodeURIComponent(m.path)}&token=${encodeURIComponent(o.token)}`, protocols);
		ws.binaryType = "arraybuffer";
		const l: Link = { ws, n: 0, parts: [], wait: [], heard: Date.now() };
		links.set(sid, l);
		watch ??= singleInterval(`relay-ports:${o.base}:${sid}`, quietly(() => { for (const [id, x] of links) if (Date.now() - x.heard > quietMs) { drop(id); refuse(id); } }), Math.max(20, quietMs / 4));
		ws.addEventListener("open", quietly(() => { o.send({ kind: "port-open", sid, n: l.n++, protocol: ws.protocol }); for (const go of l.wait.splice(0)) go(); }));
		ws.addEventListener("message", quietly((e: MessageEvent) => {
			const t = typeof e.data === "string", bytes = Buffer.from(e.data);
			for (let i = 0; i < bytes.length || i === 0; i += PIECE) o.send({ kind: "port-data", sid, n: l.n++, b: bytes.subarray(i, i + PIECE).toString("base64url"), ...(t ? { t: 1 } : {}), ...(i + PIECE < bytes.length ? { more: 1 } : {}) });
		}));
		ws.addEventListener("close", quietly((e: CloseEvent) => { if (links.get(sid) === l) { drop(sid); o.send({ kind: "port-close", sid, n: l.n++, code: e.code }); } }));
	};
	const data = (l: Link, m: PortFrame) => {
		l.heard = Date.now();
		if (typeof m.b !== "string") return;
		l.parts.push(Buffer.from(m.b, "base64url"));
		if (m.more) return;
		const whole = Buffer.concat(l.parts); l.parts = [];
		const go = () => l.ws.send(m.t ? whole.toString("utf8") : whole);
		// Data right after port-open can beat the loopback socket's open: it waits for it.
		if (l.ws.readyState === WebSocket.OPEN) go(); else if (l.ws.readyState === WebSocket.CONNECTING) l.wait.push(go);
	};
	const alive = (sids: unknown) => { for (const id of (Array.isArray(sids) ? sids : []).slice(0, MOST)) { const l = links.get(String(id)); if (l) l.heard = Date.now(); else refuse(String(id)); } };
	/** One frame from the page; false when it is not ours. */
	const frame = (m: PortFrame): boolean => {
		const sid = String(m.sid ?? "").slice(0, 100), l = links.get(sid);
		switch (m.kind) {
			case "port-open": if (!l) open(sid, m); return true;
			case "port-data": if (l) data(l, m); return true;
			case "port-alive": alive(m.sids); return true;
			case "port-close": drop(sid); return true;
			default: return false;
		}
	};
	return { frame, close: () => { for (const id of [...links.keys()]) drop(id); }, size: () => links.size };
}
