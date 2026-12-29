// @area relay/pins @speed commit
// brook 2026-12-29 (phi under 1 GB): a session sends the hub only what changed. Rule: what the hub ends up with is always equal to the
// whole snapshot; when it cannot be, the hub says so and the whole one goes out.
import assert from "node:assert/strict";
import test from "node:test";
import { changedBody, changeTaker, reuse } from "../../../plugins/remote/session/changes.ts";

const msg = (id, text = `text ${id} `.repeat(200)) => ({ id: String(id), role: "user", text });
const models = Array.from({ length: 50 }, (_, i) => ({ id: `m${i}`, name: `Model ${i}` }));
const snap = (messages, extra = {}) => ({ name: "s", busy: false, models, ...extra, messages });
function rig() {
	const pi = changedBody(), hub = changeTaker(), s = { pi, hub, row: undefined, bytes: 0, refused: 0 };
	s.put = async body => {
		const n = pi.next(body); if (n.same) return "same";
		await n.send(async json => {
			const whole = hub.whole(JSON.parse(json), s.row);
			if (!whole) { s.refused++; return new Response("{}", { status: 409 }); }
			s.bytes = json.length; s.row = { ...whole, messages: reuse(whole.messages, s.row?.messages) };
			return Response.json({ rev: hub.rev(s.row.messages, whole.messages.length) });
		});
		assert.deepEqual(s.row, JSON.parse(JSON.stringify(body)), "the hub has the whole snapshot");
		return "sent";
	};
	return s;
}
const list = (from, n) => Array.from({ length: n }, (_, i) => msg(from + i));

test("one new message costs one message, also when the oldest leaves, and unchanged ones stay the hub's own objects", async () => {
	const s = rig(), full = JSON.stringify(snap(list(0, 200))).length;
	await s.put(snap(list(0, 200))); assert.ok(s.bytes >= full, "the first is whole");
	const kept = s.row.messages[50];
	await s.put(snap(list(1, 200))); assert.ok(s.bytes < full / 50, `${s.bytes} of ${full}`);
	assert.equal(s.row.messages[49], kept);
	assert.equal(await s.put(snap(list(1, 200))), "same");
});

test("equal to the whole snapshot after any change, in any order", async () => {
	const s = rig();
	let seed = 7; const rnd = n => (seed = seed * 16807 % 2147483647) % n;
	let rows = list(0, 30), next = 30, extra = {};
	const steps = [
		() => rows.push(msg(next++)), () => rows.shift(), () => rows.pop(), () => rows.splice(rnd(rows.length + 1), 1), () => rows.splice(rnd(rows.length + 1), 0, msg(next++)),
		() => { const i = rnd(rows.length + 1); if (rows[i]) rows[i] = msg(rows[i].id, `changed ${next++}`); }, () => { rows = list(next, 5); next += 5; }, () => { rows = []; }, () => rows.reverse(),
		() => { if (rows[0]) rows.push({ ...rows[0] }); }, () => { extra = { ...extra, busy: !extra.busy }; }, () => { extra = { ...extra, models: rnd(2) ? undefined : models.slice(rnd(50)) }; }, () => { extra = { ...extra, commands: [{ name: `c${rnd(3)}` }] }; },
	];
	for (let i = 0; i < 3000; i++) { rows = [...rows]; steps[rnd(steps.length)](); await s.put(snap(rows, extra)); }
	assert.equal(s.refused, 0);
});

test("a hub that restarted, has another list, or gets nonsense asks for the whole one", async () => {
	const s = rig(); await s.put(snap(list(0, 10)));
	s.row = undefined; await s.put(snap(list(0, 11))); assert.equal(s.refused, 1);
	s.row = { ...s.row, messages: [...s.row.messages] }; await s.put(snap(list(0, 12))); assert.equal(s.refused, 2);
	const base = s.hub.rev(s.row.messages, 12);
	for (const run of [[0, 13], [-1, 2], [0, 0], [0.5, 1], ["a", 1], []]) assert.equal(s.hub.whole({ base, messages: [run] }, s.row), undefined, JSON.stringify(run));
	assert.equal(s.hub.whole({ base: "other", messages: [] }, s.row), undefined);
	assert.deepEqual(s.hub.whole({ base, kept: ["name", "models"], messages: [[0, 12]] }, s.row), { models, messages: s.row.messages }, "only the known large fields are taken from before");
});

test("an older hub gives no rev, and one that left a message out gives none: whole snapshots go out", async () => {
	const pi = changedBody(), a = snap(list(0, 5)), b = snap(list(0, 6)), sent = [], put = async json => { sent.push(json); return Response.json({ ok: true }); };
	await pi.next(a).send(put); await pi.next(b).send(put);
	assert.deepEqual(sent, [a, b].map(x => JSON.stringify(x))); assert.equal(pi.next(b).same, true);
	assert.equal(changeTaker().rev(list(0, 4), 5), undefined);
});

test("a send that failed is not taken as sent", async () => {
	const pi = changedBody(), a = snap(list(0, 5));
	await assert.rejects(pi.next(a).send(async () => new Response("", { status: 500 })), /500/);
	assert.equal(pi.next(a).same, false); assert.equal(pi.known(), false);
});
