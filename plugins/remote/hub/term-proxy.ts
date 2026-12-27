// The hub's door to the terminal host (apps/phi-term-host, built by rust-bin.ts): /api/term/* requests and /api/term/ws/<tab> sockets, both only after
// the hub's own login check, forwarded over the host's unix socket. The host is started on first use (detached, so it
// outlives hub handoffs) and found again by its socket.
import { quietly, quietlyVoid } from "../../core/stale.ts";
import { spawn } from "node:child_process";
import { request, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { termAsset } from "../web/assets/term-assets.ts";
import { connect } from "node:net";
import type { Duplex } from "node:stream";
import { join } from "node:path";
import { phiHome } from "../../core/phi-home.ts";
import { crateBinary, crateDir, crateHash } from "./rust-bin.ts";

const termSocketPath = (home = phiHome()) => join(home, "term.sock");
/** The longest unix socket path the system takes (sun_path less its end byte). */
const maxSocketPath = process.platform === "darwin" ? 103 : 107;
/** The code the hub would start (x-phi-host-code). Each release is its own folder, so a host can't see a new release by
 *  re-reading its own files: a host whose --code differs swaps itself out at the next moment no tab is open (brook 12-20:
 *  the host stayed on 01:28's build for half an hour after a release). */
let hostCode: string | undefined;
const currentHostCode = () => hostCode ??= crateHash(crateDir("phi-term-host"));
/** Relay rule: what the phone may ask through the encrypted relay. */
export const termRelayAllowed = (path: string, method: string) => /^\/api\/term\/(open-session|history|upload)$/.test(path) && method === "POST";

const alive = (socket: string) => new Promise<boolean>(ok => { const s = connect(socket); s.once("connect", quietly(() => { s.destroy(); ok(true); })); s.once("error", quietly(() => ok(false))); });

export function termProxy(o: { socket?: string; start?: boolean; session?: (id: string) => { pid?: number; cwd: string } | undefined } = {}) {
	const socket = o.socket ?? termSocketPath();
	let starting: Promise<void> | undefined;
	const ensure = () => starting ??= (async () => {
		if (await alive(socket)) return;
		if (Buffer.byteLength(socket) > maxSocketPath) throw Error(`terminal host cannot start: its socket path has ${Buffer.byteLength(socket)} characters, over the system's ${maxSocketPath}: ${socket}`);
		if (o.start !== false) spawn(await crateBinary("phi-term-host"), ["--socket", socket, "--parent", String(process.pid), "--code", currentHostCode()], { detached: true, stdio: "ignore", env: process.env }).unref();
		for (let i = 0; i < 100; i++) { if (await alive(socket)) return; await new Promise(r => setTimeout(r, 50)); }
		throw Error("terminal host did not start");
	})().finally(() => { starting = undefined; });

	// A hub that finds a host already running (after a handoff) tells it it is alive, so its tabs stay.
	void alive(socket).then(up => { if (up) request({ socketPath: socket, path: "/hello", method: "POST", headers: { "x-phi-hub": String(process.pid), "x-phi-host-code": currentHostCode() } }).on("error", quietly(() => {})).end(); }).catch(() => {});
	/** Forward one /api/term request (already authorised). */
	async function http(req: IncomingMessage, res: ServerResponse, raw?: string) {
		await ensure();
		let body = raw ?? await new Promise<string>(ok => { let b = ""; req.on("data", quietly((c: Buffer) => { b += c; })); req.on("end", quietly(() => ok(b))); });
		// The terminal view names a session by id only; its pid and cwd are the hub's own, never the page's.
		if (/^\/api\/term\/open-session(\?|$)/.test(req.url ?? "")) {
			let a: Record<string, unknown> = {}; try { a = JSON.parse(body) ?? {}; } catch { /* the host answers a bad body */ }
			const s = o.session?.(String(a.id));
			body = JSON.stringify(a.shell === true ? { id: a.id, shell: true, cwd: s?.cwd } : { id: a.id, ...(typeof a.device === "string" ? { device: a.device, pid: s?.pid, cwd: s?.cwd } : {}) });
		}
		await new Promise<void>(done => {
			const r = request({ socketPath: socket, path: req.url, method: req.method, headers: { "content-type": "application/json", "x-phi-hub": String(process.pid), "x-phi-host-code": currentHostCode() } }, quietly((up: IncomingMessage) => {
				res.writeHead(up.statusCode ?? 502, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
				up.pipe(res); up.on("end", quietly(done));
			}));
			r.on("error", quietly(() => { if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "terminal host unavailable" })); done(); }));
			r.end(body);
		});
	}
	/** Splice an authorised WebSocket upgrade onto the host. */
	async function upgrade(req: IncomingMessage, client: Duplex, head: Buffer) {
		try { await ensure(); } catch { client.destroy(); return; }
		const up = connect(socket);
		up.on("error", quietly(() => client.destroy()));
		client.on("error", quietly(() => up.destroy()));
		up.on("connect", quietly(() => {
			const lines = [`${req.method} ${req.url} HTTP/1.1`, `x-phi-hub: ${process.pid}`, `x-phi-host-code: ${currentHostCode()}`];
			for (let i = 0; i < req.rawHeaders.length; i += 2) if (!/^authorization$/i.test(req.rawHeaders[i])) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
			up.write(lines.join("\r\n") + "\r\n\r\n");
			if (head?.length) up.write(head);
			up.pipe(client); client.pipe(up);
		}));
	}
	/** /term/<name>: the engines and font, cached a day (no login: public library files). */
	function asset(res: ServerResponse, path: string) {
		const a = termAsset(path);
		res.writeHead(a ? 200 : 404, { "content-type": a?.type ?? "text/plain", "cache-control": a ? "public, max-age=86400" : "no-store" });
		res.end(a?.body ?? "not found");
	}
	/** Tab sockets (/api/term/ws/<tab>) on the hub's server, and `other`'s own paths, only when `allowed` (token in the query, or a trusting transport). */
	function sockets(server: Server, allowed: (req: IncomingMessage, token: string | null) => Promise<boolean>, other?: (url: URL, req: IncomingMessage, sock: Duplex, head: Buffer) => boolean) {
		server.on("upgrade", quietlyVoid(async (req: IncomingMessage, sock: Duplex, head: Buffer) => {
			const url = new URL(req.url ?? "/", "http://localhost");
			if (!(await allowed(req, url.searchParams.get("token")))) return sock.destroy();
			if (other?.(url, req, sock, head)) return;
			if (!/^\/api\/term\/ws\/\d+$/.test(url.pathname)) return sock.destroy();
			url.searchParams.delete("token"); req.url = url.pathname + url.search;
			await upgrade(req, sock, head);
		}));
	}
	/** The hub's one call for /api/term/* and /term/<asset>. */
	const route = (req: IncomingMessage, res: ServerResponse, path: string) => path.startsWith("/term/") ? asset(res, path) : http(req, res);
	return { http, upgrade, ensure, route, sockets };
}
