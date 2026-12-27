// @area relay/pins @speed pr
// brook 12-27 (a separate address for Mac pages): "The Mac makes a secret for exactly one port with an end time". Rules, with
// the real hub and relay code and a bare socket in the ticket's room, as a hostile page could open:
// - only a port that is open today gets a ticket (posted in the last day, or opened by Phi), never the hub's own;
// - its room answers that port's files and sockets: no Phi route, no session, no other port even when the frame names one;
// - a wrong port, an ended ticket and a made-up one find an empty room;
// - 24 hours for a posted page; for VS Code until it ends; an open ticket is used again and outlives a hub restart;
// - when a server ends first, the hub lets go of its sockets (or hub.close() in the first test never returns);
// - the Mac sits in both relay slots; a relay without page addresses gives none and nothing is written;
// - the addresses go on and off at the relay alone: the Mac follows by itself, and off ends every ticket.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import { WebSocket as WS, WebSocketServer } from "ws";
import { openRelayFrame, relayRoom, sealRelayFrame } from "../../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { portMac, portRelay, until } from "../../../helpers/port-relay.mjs";

async function site(t, name) {
	const asked = [], srv = createServer((q, r) => { asked.push(q.url); r.writeHead(200, { "content-type": "text/html" }); r.end(name); }), wss = new WebSocketServer({ server: srv });
	wss.on("connection", ws => ws.on("message", d => ws.send(`${name} ${d}`)));
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	const stop = () => new Promise(r => { for (const w of wss.clients) w.terminate(); srv.closeAllConnections(); srv.close(r); });
	t.after(() => void stop());
	return { port: srv.address().port, asked, stop };
}
const ask = async (mac, port, path = "/") => { const r = await mac.tickets.page(JSON.stringify({ port, path })); return { ...r, address: r.body?.address }; };
const ticketOf = address => new URLSearchParams(new URL(address).hash.slice(1)).get("phi");
/** A socket in the room a ticket opens on a port's address. */
async function enter(t, relay, port, ticket) {
	const key = `${port}.${ticket}`, ws = new WS(`${relay.host(port).replace("http", "ws")}/.phi/socket/${relayRoom(key)}/phone`, { origin: relay.host(port) }), got = [], signals = [];
	ws.on("message", d => { const s = JSON.parse(String(d)).signal; if (s) signals.push(s); else got.push(openRelayFrame(key, String(d))); });
	await new Promise((ok, bad) => { ws.on("open", ok); ws.on("error", bad); }); t.after(() => ws.terminate());
	await until("a first word", () => signals.length);
	const send = m => ws.send(sealRelayFrame(key, m)), file = async m => { const id = randomBytes(4).toString("hex"); send({ kind: "file", id, method: "GET", ...m }); return until("an answer", () => got.find(x => x.id === id)); };
	return { got, signals, send, file, text: async m => Buffer.from((await file(m)).body?.data ?? "", "base64").toString() };
}

test("a ticket opens one port: its files and sockets, no other port, no Phi route, no session", { timeout: 30_000 }, async t => {
	const relay = await portRelay(), a = await site(t, "A"), b = await site(t, "B"), shut = await site(t, "SHUT"); t.after(relay.close);
	const mac = await portMac(t, relay, { posted: [a.port, b.port] });
	assert.equal((await ask(mac, shut.port)).status, 403, "never posted"); assert.equal((await ask(mac, mac.hub.port)).status, 403, "the hub's own");
	const { address } = await ask(mac, a.port, "/x?y=1");
	assert.ok(address.startsWith(`${relay.host(a.port)}/.phi/open#phi=`)); assert.equal(new URLSearchParams(new URL(address).hash.slice(1)).get("to"), "/x?y=1");
	const room = await enter(t, relay, a.port, ticketOf(address));
	assert.deepEqual(room.signals, ["agent-online"]);
	assert.equal(await room.text({ path: "/x" }), "A");
	assert.equal(await room.text({ path: "/x", port: b.port }), "A", "a port in the frame counts for nothing");
	room.send({ kind: "port-open", sid: "s", port: b.port, path: "/" }); room.send({ kind: "port-data", sid: "s", b: Buffer.from("hi").toString("base64url"), t: 1 });
	assert.equal(Buffer.from((await until("an echo", () => room.got.find(m => m.kind === "port-data"))).b, "base64url").toString(), "A hi");
	const before = room.got.length;
	for (const m of [{ kind: "hello" }, { kind: "request", id: "r", path: "/api/sessions", method: "GET", body: "" }, { kind: "request", id: "p", path: "/api/pin-proxy", method: "POST", body: JSON.stringify({ port: b.port, path: "/" }) }, { kind: "request", id: "t", path: "/api/port-ticket", method: "POST", body: JSON.stringify({ port: b.port }) }, { kind: "term-open", sid: "q", path: "/api/term/ws/0" }]) room.send(m);
	assert.equal(await room.text({ path: "/api/sessions" }), "A", "a Phi path is a path of the page's own server");
	assert.equal(room.got.length, before + 1, "nothing else was answered");
	assert.equal(b.asked.filter(u => u !== "/").length + shut.asked.length, 0);
	const other = await ask(mac, b.port); assert.notEqual(ticketOf(other.address), ticketOf(address), "each port its own secret");
});

test("a wrong port, an ended ticket and a made-up one get nothing", { timeout: 30_000 }, async t => {
	const relay = await portRelay(), a = await site(t, "A"), b = await site(t, "B"); t.after(relay.close);
	const mac = await portMac(t, relay, { posted: [a.port, b.port] }), key = ticketOf((await ask(mac, a.port)).address); await ask(mac, b.port);
	assert.deepEqual((await enter(t, relay, b.port, key)).signals, ["agent-offline"], "A's ticket on B's address");
	assert.deepEqual((await enter(t, relay, a.port, randomBytes(32).toString("base64url"))).signals, ["agent-offline"], "made up");
	const room = await enter(t, relay, a.port, key);
	mac.clock.skew = 13 * 3600_000; assert.notEqual(ticketOf((await ask(mac, a.port)).address), key, "past half its time a new one is made"); assert.equal(await room.text({ path: "/" }), "A", "the old one still runs");
	mac.clock.skew = 24 * 3600_000 + 1000;
	const asked = a.asked.length; room.send({ kind: "file", id: "late", method: "GET", path: "/late" });
	await until("the Mac left the room", () => room.signals.at(-1) === "agent-offline");
	assert.equal(a.asked.length, asked, "nothing reached the page's server");
	assert.ok(!readFileSync(mac.path, "utf8").includes(key), "gone from the Mac's file");
});

test("VS Code's ticket lasts as long as VS Code, and a new start gives a new one", { timeout: 30_000 }, async t => {
	const relay = await portRelay(), code = await site(t, "CODE"); t.after(relay.close);
	const mac = await portMac(t, relay, { posted: [code.port] }), open = started => mac.tickets.code({ port: code.port, path: "/?folder=%2Fa", ...(started ? { started } : {}) }).address;
	const first = open(true), key = ticketOf(first), room = await enter(t, relay, code.port, key);
	mac.clock.skew = 72 * 3600_000; assert.equal(open(), first, "asked again while it runs: the same address, so an open one is not loaded anew");
	assert.equal(await room.text({ path: "/" }), "CODE");
	assert.notEqual(open(true), first, "started anew"); await until("the old room is empty", () => room.signals.at(-1) === "agent-offline");
	const second = await enter(t, relay, code.port, ticketOf(open())); await code.stop();
	await until("ended with it", () => second.signals.at(-1) === "agent-offline");
	assert.equal(readFileSync(mac.path, "utf8"), "[]");
});

test("the Mac waits in both slots, and a restarted hub takes the open tickets up again", { timeout: 30_000 }, async t => {
	const relay = await portRelay(), a = await site(t, "A"); t.after(relay.close);
	const mac = await portMac(t, relay, { posted: [a.port] }), { address } = await ask(mac, a.port);
	await until("both", () => relay.agents("blue") === 2 && relay.agents("green") === 2);
	assert.equal(statSync(mac.path).mode & 0o777, 0o600);
	const old = mac.tickets; old.retire(); mac.tickets = mac.make(); await mac.tickets.ready;
	assert.equal((await ask(mac, a.port)).address, address);
	const room = await enter(t, relay, a.port, ticketOf(address)); assert.equal(await room.text({ path: "/" }), "A"); old.stop();
});

test("a relay without page addresses: no address, no file, /api/code answered as before", { timeout: 30_000 }, async t => {
	const relay = await portRelay({ pages: false }), a = await site(t, "A"); t.after(relay.close);
	const mac = await portMac(t, relay, { posted: [a.port] }), answer = { port: a.port, path: "/" };
	assert.equal((await ask(mac, a.port)).address, ""); assert.equal(mac.tickets.code(answer), answer);
	assert.equal(existsSync(mac.path), false); assert.equal(relay.agents("blue"), 1, "Phi's own link only");
});

test("switched on and off at the relay: the Mac follows within a minute of use, and off ends every ticket", { timeout: 30_000 }, async t => {
	const relay = await portRelay({ pages: false }), a = await site(t, "A"); t.after(relay.close);
	const mac = await portMac(t, relay, { posted: [a.port] }), on = { PORT_PAGES: relay.host("*"), PHI_ORIGIN: relay.phi }, later = () => { mac.clock.skew += 61_000; };
	const address = () => mac.tickets.code({ port: a.port, path: "/" }).address;
	assert.equal(address(), undefined); Object.assign(relay.env, on); later();
	await until("on", address); await until("the Mac in its room", () => relay.agents("blue") === 2);
	for (const k of Object.keys(on)) delete relay.env[k]; later();
	await until("off", () => address() === undefined); assert.equal(readFileSync(mac.path, "utf8"), "[]");
	assert.deepEqual(await ask(mac, a.port), { status: 200, body: { address: "" }, address: "" });
});
