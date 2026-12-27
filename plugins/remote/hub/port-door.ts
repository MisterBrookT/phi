// WebSockets to a server on the Mac's own 127.0.0.1, for pages shown through the pin proxy (VS Code, a dev server's live
// reload): /api/port/<port>/ws?path=<path> is joined to that port after the hub's own login check. Only ports an action
// opened (grant) or a session's recent link names are reachable, never any other local port.
import { quietly } from "../../core/stale.ts";
import type { IncomingMessage } from "node:http";
import { connect, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import { pinProxy, sessionPorts } from "./pin-proxy.ts";

const doorRe = /^\/api\/port\/(\d{2,5})\/ws$/;

function portDoor(mayOpen: (port: number) => boolean) {
	/** Join an authorised upgrade to the port. False when the path is not ours. */
	return (url: URL, req: IncomingMessage, client: Duplex, head: Buffer): boolean => {
		const m = doorRe.exec(url.pathname);
		if (!m) return false;
		const port = Number(m[1]), path = url.searchParams.get("path") ?? "/";
		// The path goes into a raw request line: one path, no line breaks or spaces.
		if (!mayOpen(port) || !/^\/(?!\/)[\x21-\x7e]*$/.test(path)) { client.destroy(); return true; }
		const lines = [`GET ${path} HTTP/1.1`, `Host: 127.0.0.1:${port}`, `Origin: http://127.0.0.1:${port}`];
		// Phi's login and cookies stay here; the server sees a local visitor.
		for (let i = 0; i < req.rawHeaders.length; i += 2) if (!/^(authorization|cookie|host|origin)$/i.test(req.rawHeaders[i])) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
		// A dev server that listens only on IPv6 (vite, next) refuses 127.0.0.1: try ::1 once.
		const join = (host: string) => {
			const up = connect(port, host);
			let joined = false;
			up.setNoDelay(true);
			up.on("connect", quietly(() => { joined = true; up.write(lines.join("\r\n") + "\r\n\r\n"); if (head?.length) up.write(head); up.pipe(client); client.pipe(up); }));
			up.on("error", quietly(() => { if (!joined && host === "127.0.0.1") join("::1"); else client.destroy(); }));
			// The server went first (VS Code ended): without this the page's end stays half open, and the hub can never close.
			up.on("close", quietly(() => { if (joined) (client as Socket).destroySoon(); }));
			client.on("error", quietly(() => up.destroy()));
			client.on("close", quietly(() => up.destroy()));
		};
		join("127.0.0.1");
		return true;
	};
}

/** Which Mac ports pages may reach, for files (the pin proxy) and sockets alike; the hub's own port never. */
export function portAccess(own: () => number, messages: () => { text?: string; timestamp?: number }[]) {
	const opened = new Set<number>(), links = () => sessionPorts(messages(), Date.now(), [own()]);
	return {
		/** An action just opened this port. */
		open: (port: number) => { opened.add(port); },
		files: (input: unknown) => pinProxy(input, { ports: () => opened, autoPorts: links, blocked: [own()] }),
		door: portDoor(port => port !== own() && (opened.has(port) || links().has(port))),
	};
}
