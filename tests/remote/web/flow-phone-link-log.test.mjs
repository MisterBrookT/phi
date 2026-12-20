// @area relay/pins @speed commit
// brook 11-17 ~19:58: "about 1h ago, my phone cannot connect to it. so if the blue-green ready, later hope the connection
// is stable?" The Mac's relay.log showed nothing wrong, and the phone kept no record. So the phone keeps a ring of its own
// link events, the Mac stores them in ~/.phi/phone-link.log tagged iPhone/iPad, `phi doctor` names the last outage, the
// Mac agent writes "relay ok blue,green" every 10 min, and a phone whose slot lost the Mac moves to the other slot.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { remoteRelayWebScript } from "../../../plugins/remote/web/remote-relay-web.ts";
import { writePhoneLink, startRelayAgents } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { phoneLink } from "../../../scripts/doctor.mjs";

const phone = (ua = "iPhone") => {
	const store = {}, ctx = { localStorage: store, navigator: { userAgent: ua, maxTouchPoints: 5 }, innerWidth: 402, innerHeight: 874, addEventListener() {}, document: { addEventListener() {}, hidden: false }, Date, JSON, Number, String, Array, Math };
	vm.createContext(ctx); vm.runInContext(remoteRelayWebScript + ";this.phiLink=phiLink;this.relayOtherSlot=relayOtherSlot;this.phiDevice=phiDevice;this.relayHasRouter=relayHasRouter", ctx);
	return ctx;
};

test("ring log: link events go to localStorage.phiLinkLog with time, event and slot, keeping only the last 200", () => {
	const p = phone();
	for (let i = 0; i < 250; i++) p.phiLink("close", { c: 1006 });
	p.phiLink("up");
	const l = JSON.parse(p.localStorage.phiLinkLog);
	assert.equal(l.length, 200);
	assert.equal(l.at(-1).e, "up"); assert.equal(l[0].c, 1006); assert.ok(l[0].t > 0); assert.equal(l[0].s, "");
	assert.equal(p.phiDevice(), "iPhone"); assert.equal(phone("Mozilla (iPad; CPU OS 18)").phiDevice(), "iPad");
});

test("fallback target: the other slot only when /slots lists both; an old relay or a bad answer gives none", () => {
	const p = phone();
	assert.equal(p.relayOtherSlot({ live: "blue", slots: ["blue", "green"] }, "blue"), "green");
	assert.equal(p.relayOtherSlot({ live: "blue", slots: ["blue", "green"] }, "green"), "blue");
	assert.equal(p.relayOtherSlot({ live: "green", slots: ["blue", "green"] }, ""), "blue", "a slot-less socket sits on live");
	assert.equal(p.relayOtherSlot({ live: "blue", slots: ["blue"] }, "blue"), "");
	assert.equal(p.relayOtherSlot(undefined, "blue"), "");
});

// brook 11-25: 288 "slots-fail <!doctype" a day, all from pages not served by the router (the Mac's own page, the
// Simulator dev server), whose /slots got the hub's HTML. Those pages stop asking, as for an old relay's 404.
test("router check: only a JSON /slots answer means a router; a 404 or an HTML page means none", () => {
	const p = phone(), r = (status, type) => ({ status, headers: { get: () => type } });
	assert.equal(p.relayHasRouter(r(200, "application/json")), true);
	assert.equal(p.relayHasRouter(r(200, "text/html; charset=utf-8")), false);
	assert.equal(p.relayHasRouter(r(404, "application/json")), false);
	assert.equal(p.relayHasRouter(r(200, null)), false);
});

test("Mac store: phone-link.log gets one JSON line per event, tagged with the device; doctor shows the last outage", () => {
	const home = mkdtempSync(join(tmpdir(), "phi-plink-")), file = join(home, "phone-link.log");
	const t = Date.parse("2025-11-17T10:58:00Z");
	assert.equal(writePhoneLink(JSON.stringify({ device: "iPhone", build: "b1", events: [{ t, e: "close", c: 1006, s: "blue" }, { t: t + 1000, e: "agent-offline", s: "blue" }, { t: t + 65_000, e: "up", s: "green" }, { e: "bad" }] }), file), 3);
	const rows = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
	assert.deepEqual(rows[0], { at: "2025-11-17T10:58:00.000Z", device: "iPhone", build: "b1", e: "close", c: 1006, s: "blue" });
	const d = phoneLink({ home });
	assert.ok(d.ok); assert.match(d.msg, /last outage iPhone 11-17 10:58:00Z to 11-17 10:59:05Z \(65 s, began with close 1006 on blue\)/);
	assert.match(phoneLink({ home: mkdtempSync(join(tmpdir(), "phi-plink-")) }).msg, /no phone link log yet/);
	writeFileSync(file, JSON.stringify({ at: "2025-11-17T11:00:00.000Z", device: "iPad", e: "up" }) + "\n");
	assert.match(phoneLink({ home }).msg, /no outage logged/);
});

test("Mac agent: a 'relay ok <slots>' line on a timer (10 min by default) naming the slot sockets that are up", async () => {
	const lines = [];
	const a = startRelayAgents({ origin: "http://127.0.0.1:9/", secret: "s".repeat(43), localBase: "http://127.0.0.1:9", localToken: "t", okMs: 50, probeMs: 1e9, fetcher: async () => ({ ok: false }), onState: s => lines.push(s) });
	a.ready.catch(() => {});
	await new Promise(r => setTimeout(r, 130));
	a.stop();
	assert.ok(lines.some(l => /^down \(no slot socket open\)$|^ok /.test(l)), lines.join("|"));
});

// brook 12-20 (via tools): the iPad's slash bug could not be pinned to a page, because the log said nothing about which one.
// Rule: each line names the page the events came from (v1 or v2) when the page says it; anything else is left out.
test("Mac store: a link line names its page (v1 or v2)", () => {
	const home = mkdtempSync(join(tmpdir(), "phi-plink-")), file = join(home, "phone-link.log"), t = Date.parse("2026-12-20T08:00:00Z");
	writePhoneLink(JSON.stringify({ device: "iPad", page: "v2", build: "b", events: [{ t, e: "up", s: "green" }] }), file);
	writePhoneLink(JSON.stringify({ device: "iPad", page: "<x>", build: "b", events: [{ t, e: "up", s: "green" }] }), file);
	const rows = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
	assert.equal(rows[0].page, "v2"); assert.equal(rows[1].page, undefined);
});

test("page: the batch it sends names its page (v1, or v2 from <html data-page=v2>)", async () => {
	for (const [dataset, want] of [[{ page: "v2" }, "v2"], [{}, "v1"]]) {
		const p = phone("Mozilla (iPad; CPU OS 18)"), sent = [];
		p.document.documentElement = { dataset };
		vm.runInContext("relayApi=async(path,o)=>{sentTo.push(JSON.parse(o.body))};this.flush=phiLinkFlush", Object.assign(p, { sentTo: sent }));
		p.phiLink("up"); await p.flush();
		assert.equal(sent[0]?.page, want);
	}
});
