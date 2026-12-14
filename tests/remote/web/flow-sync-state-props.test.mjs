// @area relay/pins @speed commit
// brook 12-10 (the invariants report, #3): "phone state after reconnect: extract a pure reducer (snapshot plus events to
// state) from the phone page script, with no behavior change, and add a fast-check property: state after a reconnect
// equals the Mac snapshot, for any event order."
// The reducer is core/sync-state.ts syncState (the page embeds its source). The hub is the real one: any interleaving of
// Mac snapshots (append, edit, shrink, a new session file, meta change), phone reads, and replies the phone lost; then a
// reconnect read. After it the phone's messages are the Mac's from `older` on, and its meta is the Mac's.
import test from "node:test";
import assert from "node:assert/strict";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { syncState } from "../../../plugins/remote/web/core/sync-state.ts";
import { checkAsync, fc } from "../../helpers/props.mjs";
import pieces from "../../../plugins/remote/web/core/js/08-sessions.ts";

const token = "sync-props-token-1234567890ab";
const auth = { authorization: `Bearer ${token}` };

test("the page runs the very same syncState", () => {
	assert.ok(pieces.includes("function syncState(") && pieces.includes("const s=syncState(id,have,r)"));
});

const msg = fc.record({ role: fc.constantFrom("user", "assistant"), text: fc.string({ maxLength: 6 }) });
const event = fc.oneof(
	fc.record({ t: fc.constant("append"), m: fc.array(msg, { minLength: 1, maxLength: 4 }) }),
	fc.record({ t: fc.constant("edit"), at: fc.nat(), text: fc.string({ maxLength: 6 }) }),
	fc.record({ t: fc.constant("shrink"), by: fc.integer({ min: 1, max: 3 }) }),
	fc.record({ t: fc.constant("newFile") }),
	fc.record({ t: fc.constant("meta"), name: fc.constantFrom("a", "b", "c") }),
	fc.record({ t: fc.constant("read") }),
	fc.record({ t: fc.constant("lost") }),
	fc.record({ t: fc.constant("readAll") }),
);

test("after a reconnect the phone state equals the Mac snapshot, for any order of Mac updates, reads and lost replies", { timeout: 120_000 }, async t => {
	const hub = await startRemoteHub({ token, port: 0, devPages: async () => undefined, eventPingMs: 60_000 }); t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	let run = 0;
	await checkAsync(fc.asyncProperty(fc.array(event, { maxLength: 14 }), async events => {
		const id = `s${run++}`;
		let file = 0, seq = 0, mac = { name: "a", messages: [] }, phone = null;
		const put = () => fetch(`${base}/agent/${id}`, { method: "PUT", headers: auth, body: JSON.stringify({ name: mac.name, named: true, cwd: "/tmp", busy: false, messages: mac.messages }) }).then(r => r.text());
		const read = all => fetch(`${base}/api/sessions/${id}?${all ? "after=0&all=1" : `after=${phone?.cursor || 0}`}`, { headers: auth }).then(r => r.json());
		const apply = r => { phone = syncState(id, r.reset ? null : phone, r); };
		const mk = m => ({ id: `f${file}-m${seq++}`, ...m });
		await put();
		for (const e of events) {
			if (e.t === "append") { mac = { ...mac, messages: [...mac.messages, ...e.m.map(mk)] }; await put(); }
			else if (e.t === "edit" && mac.messages.length) { const i = e.at % mac.messages.length; mac = { ...mac, messages: mac.messages.map((m, k) => k === i ? { ...m, text: e.text } : m) }; await put(); }
			else if (e.t === "shrink") { mac = { ...mac, messages: mac.messages.slice(0, Math.max(0, mac.messages.length - e.by)) }; await put(); }
			else if (e.t === "newFile") { file++; mac = { ...mac, messages: [mk({ role: "user", text: "new" })] }; await put(); }
			else if (e.t === "meta") { mac = { ...mac, name: e.name }; await put(); }
			else if (e.t === "read") apply(await read(false));
			else if (e.t === "readAll") apply(await read(true));
			else if (e.t === "lost") await read(false); // the hub answered; the reply never reached the phone
		}
		apply(await read(false)); // the reconnect read (02-stream.ts onopen -> sync(active, fresh))
		const truth = await read(true);
		const want = truth.changed.map(x => x[1]);
		assert.deepEqual(phone.messages, want.slice(phone.older), "messages from `older` on are the Mac's");
		assert.equal(phone.older + phone.messages.length, want.length, "nothing missing at the end");
		const { messages: _m, older: _o, cursor: _c, ...meta } = phone;
		assert.deepEqual(meta, truth.meta, "meta is the Mac's");
		assert.equal(phone.cursor, truth.cursor);
	}), 150);
});
