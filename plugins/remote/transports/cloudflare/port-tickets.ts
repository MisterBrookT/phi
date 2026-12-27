// Tickets for pages of servers on the Mac at an address of their own (brook 12-27, "a separate address for Mac pages"):
// a ticket is a secret for exactly one port with an end. It names a relay room of its own, where the Mac answers that
// port's files and sockets and nothing of Phi. The page address is https://<port>-pi.<domain>/; the relay's router tells the
// pattern in /slots (`pages`). No pattern: no tickets, and pages keep going through /pin/.
// Which ports: the hub's own rule (hub/port-door.ts), asked again for every file and socket.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { dirname, join } from "node:path";
import { singleInterval, singleTimeout } from "../../../core/single-timer.ts";
import { quietly, quietlyVoid } from "../../../core/stale.ts";
import { openRelayFrame, relayRequestLimit, relayRoom, relayRouter, relaySocket, sealRelayFrame } from "./relay-agent.ts";
import { relayPorts, type PortFrame } from "./relay-ports.ts";

const TICKET_MS = 24 * 3600_000, MOST = 16;
/** `server`: Phi started this server (VS Code); the ticket ends with it instead of at a time. */
interface Ticket { port: number; secret: string; until: number; server?: boolean }
/** The port is part of the key: on another port's address the same secret names an empty room. */
const ticketKey = (t: Pick<Ticket, "port" | "secret">) => `${t.port}.${t.secret}`;

function load(path: string): Ticket[] {
	try { const v = JSON.parse(readFileSync(path, "utf8")); return Array.isArray(v) ? v.filter(t => Number.isInteger(t?.port) && typeof t.secret === "string" && Number.isFinite(t.until)) : []; } catch { return []; }
}
function save(list: Ticket[], path: string) {
	mkdirSync(dirname(path), { recursive: true });
	const next = `${path}.${process.pid}.tmp`; writeFileSync(next, JSON.stringify(list), { mode: 0o600 }); renameSync(next, path);
}
const listening = (port: number) => new Promise<boolean>(ok => { const s = createConnection({ host: "127.0.0.1", port }); s.once("connect", quietly(() => { s.destroy(); ok(true); })); s.once("error", quietly(() => ok(false))); });

interface PortTicketOptions {
	origin: string; localBase: string; localToken: string; log?: (line: string) => void;
	/** Where port-tickets.json is kept. */ dir: string; now?: () => number; route?: () => ReturnType<typeof relayRouter>; checkMs?: number; retryMs?: number;
}
interface Room { stop(): void; retire(): void }
/** What a page may send; everything in it is a stranger's word. */
interface Frame extends PortFrame { id?: unknown; method?: unknown; body?: unknown; piece?: unknown }
type Reply = { status: number; body?: unknown; error?: string };

export function portTickets(o: PortTicketOptions) {
	const path = join(o.dir, "port-tickets.json"), now = o.now ?? Date.now, rooms = new Map<Ticket, Room[]>();
	let list = load(path), relay: { slots: (string | undefined)[]; pages: string } | undefined, asked = 0, running = true;

	const hub = async (body: Record<string, unknown>): Promise<Reply> => {
		const r = await fetch(`${o.localBase}/api/pin-proxy`, { method: "POST", headers: { authorization: `Bearer ${o.localToken}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
		const answer = await r.json() as { error?: string };
		return r.ok ? { status: r.status, body: answer } : { status: r.status, error: answer.error };
	};
	const live = (t: Ticket) => list.includes(t) && (t.server || t.until > now());
	const end = (t: Ticket) => {
		if (!list.includes(t)) return;
		list = list.filter(x => x !== t); save(list, path);
		for (const r of rooms.get(t) ?? []) r.stop();
		rooms.delete(t); o.log?.(`port ${t.port}: ticket ended`);
	};
	/** One frame of a ticket's room: a file of its port. No port, Phi path or session can be named here. */
	const file = async (t: Ticket, m: Frame): Promise<Reply> => {
		if (!live(t)) { end(t); return { status: 403, error: "This link has ended." }; }
		if (String(m.body ?? "").length > relayRequestLimit) return { status: 413, error: "Too large to send" };
		const r = await hub({ port: t.port, path: String(m.path ?? ""), method: String(m.method ?? "GET"), body: String(m.body ?? ""), gz: 1, pieces: 1, ...(m.piece ? { piece: m.piece } : {}) }).catch(() => ({ status: 503, error: "Mac hub unavailable" }));
		if (r.status === 502 && t.server && !await listening(t.port)) { end(t); return { status: 403, error: "This link has ended." }; }
		return r;
	};
	/** The Mac's socket in the ticket's room, in one relay slot. */
	const join1 = (t: Ticket, slot: string | undefined): Room => {
		const key = ticketKey(t), name = `${relayRoom(key).slice(0, 16)}:${slot ?? ""}`;
		const route = (o.route ?? (() => relayRouter()))();
		let on = true, ws: WebSocket, retry: ReturnType<typeof setTimeout> | undefined;
		const connect = () => {
			const me = ws = relaySocket(`${o.origin.replace(/^http/, "ws").replace(/\/$/, "")}/socket/${relayRoom(key)}/agent${slot ? `?slot=${slot}` : ""}`, route.pick());
			let heard = Date.now(), over = false, opened = false;
			me.addEventListener("open", quietly(() => { opened = true; route.ok(); }));
			const send = (message: unknown) => { if (me.readyState === WebSocket.OPEN) me.send(sealRelayFrame(key, message)); };
			const ports = relayPorts({ base: o.localBase, token: o.localToken, send });
			const done = () => { if (over) return; over = true; if (!opened) route.fail(); clearInterval(beat); ports.close(); if (on) retry = singleTimeout(`port-ticket-retry:${name}`, quietly(connect), o.retryMs ?? 1_500); };
			// The relay answers ping itself; 45 s without a word is a dead path, whose close may never come.
			const beat = singleInterval(`port-ticket-beat:${name}`, quietly(() => { if (Date.now() - heard > 45_000) { done(); me.close(); } else if (me.readyState === WebSocket.OPEN) me.send("ping"); }), 15_000);
			me.addEventListener("message", quietlyVoid(async (e: MessageEvent) => {
				heard = Date.now();
				let m: Frame; try { m = openRelayFrame(key, String(e.data)); } catch { return; }  // a pong, or not from this ticket
				if (m?.kind === "file" && typeof m.id === "string" && m.id.length <= 100) send({ kind: "response", id: m.id, ...await file(t, m) });
				else if (/^port-/.test(String(m?.kind))) { if (live(t)) ports.frame({ ...m, port: t.port }); else end(t); }
			}));
			me.addEventListener("close", quietly(done));
			me.addEventListener("error", quietly(() => { done(); try { me.close(); } catch { /* never opened */ } }));
		};
		connect();
		return { retire: () => { on = false; clearTimeout(retry); }, stop: () => { on = false; clearTimeout(retry); try { ws.close(); } catch { /* never opened */ } } };
	};
	// In every slot at once, so a release that moves the page to the other one finds the Mac there.
	const enter = (t: Ticket) => { if (relay && !rooms.has(t)) rooms.set(t, relay.slots.map(slot => join1(t, slot))); };

	const check = async () => {
		for (const t of [...list]) if (!live(t) || t.server && !await listening(t.port)) { if (running) end(t); }
	};
	/** What the router says: its slots, and the pattern of page addresses when it has one. Asked at the start and again, at most
	 *  once a minute, when a page is opened: so switching the addresses on or off at the relay needs nothing on the Mac. */
	const read = async () => {
		if (!running || now() - asked < 60_000) return;
		asked = now();
		const r = await fetch(`${o.origin.replace(/\/$/, "")}/slots`, { cache: "no-store", signal: AbortSignal.timeout(8_000) }).catch(() => undefined);
		const v = r?.ok ? await r.json().catch(() => undefined) as { slots?: unknown; pages?: unknown } | undefined : undefined;
		if (!running || !v) return;
		if (typeof v.pages !== "string" || !/^https?:\/\/\*-[a-z0-9.-]+(:\d+)?$/.test(v.pages)) { relay = undefined; for (const t of [...list]) end(t); return; }
		const slots = Array.isArray(v.slots) ? v.slots.filter((s): s is string => /^[a-z]{1,16}$/.test(String(s))) : [];
		if (relay?.pages === v.pages) return;
		relay = { slots: slots.length ? slots : [undefined], pages: v.pages };
		await check(); for (const t of list) enter(t);
	};
	const ready = read().catch(() => {}), look = () => { void read().catch(() => {}); };
	const timer = singleInterval(`port-tickets:${o.origin}`, quietlyVoid(check), o.checkMs ?? 30_000);

	/** The address that opens `at` on this port. A ticket with more than half its time left is used again: the page of an open one need not load anew. */
	const address = (port: number, at: string, server: boolean): string => {
		let t = list.find(x => x.port === port && !!x.server === server && live(x) && (server || x.until - now() > TICKET_MS / 2));
		if (!t) {
			t = { port, secret: randomBytes(32).toString("base64url"), until: now() + TICKET_MS, ...(server ? { server } : {}) };
			while (list.length >= MOST) end(list[0]);
			list = [...list, t]; save(list, path); o.log?.(`port ${port}: ticket made`);
		}
		enter(t);
		return `${relay!.pages.replace("*", String(port))}/.phi/open#${new URLSearchParams({ phi: t.secret, to: at })}`;
	};
	return {
		ready,
		/** Phi asks for a page: POST /api/port-ticket {port, path} -> {address}, "" when the relay has no page addresses. */
		async page(text: string): Promise<Reply> {
			look();
			if (!relay) return { status: 200, body: { address: "" } };
			let q: { port?: unknown; path?: unknown }; try { q = JSON.parse(text); } catch { return { status: 400, error: "bad request" }; }
			const port = Number(q?.port), seen = await hub({ port, path: "/", method: "HEAD" }).catch(() => ({ status: 503, error: "Mac hub unavailable" }));
			// The hub decides which ports; any answer of the server itself, whatever it says to HEAD, means it is there.
			if (seen.status >= 400) return seen;
			return { status: 200, body: { address: address(port, String(q.path ?? "/"), false) } };
		},
		/** The hub answered POST /api/code: its page address goes along. A server that was just started ends the tickets of the old one. */
		code<T>(answer: T): T | T & { address: string } {
			const { port, path: at, started } = (answer ?? {}) as { port?: unknown; path?: unknown; started?: unknown };
			look();
			if (!relay || !Number.isInteger(port) || typeof at !== "string") return answer;
			if (started) for (const t of list.filter(x => x.server && x.port === port)) end(t);
			return { ...answer, address: address(port as number, at, true) };
		},
		/** The hub hands over: keep answering until the next hub's sockets take the rooms, but come back to none. */
		retire: () => { running = false; clearInterval(timer); for (const r of [...rooms.values()].flat()) r.retire(); },
		stop: () => { running = false; clearInterval(timer); for (const r of [...rooms.values()].flat()) r.stop(); rooms.clear(); },
	};
}
export type PortTickets = ReturnType<typeof portTickets>;
