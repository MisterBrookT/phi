// @area relay/pins @speed commit
// brook 2026-12-10 (invariants report, gap #4): "Phone outbox plus hub restart: write a fast-check property or model test
// for at-most-once, in-order delivery across a hub restart and the 200-cid window. If it finds a counterexample, fix it
// with one design (e.g. persist the delivered-cid set in phi.db)."
// The phone outbox (31-submit.ts) retries a prompt with the same cid until the hub answers; a reply lost just before the
// hub restarts means the retry reaches a new hub process. Model: ops {send, retry an earlier cid, Mac poll, hub restart}
// against the real hub on one phi home.
//  O1 at most once: no cid reaches Pi twice, across any number of restarts (counterexample before the fix: send, poll,
//     restart, retry -> the new hub had forgotten the cid and queued it again);
//  O2 order: the cids Pi gets are in the order the phone first sent them.
// Bound: the hub remembers the last 200 cids per session (a retry older than that is out of scope, see the last test).
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkAsync, fc } from "../../helpers/props.mjs";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const token = "outbox-token-1234567890", auth = { authorization: `Bearer ${token}` };

async function rig(t) {
	const phiHome = await mkdtemp(join(tmpdir(), "phi-outbox-")); t.after(() => rm(phiHome, { recursive: true, force: true, maxRetries: 5 }));
	const r = { hub: await startRemoteHub({ token, port: 0, home: phiHome, phiHome }) };
	t.after(() => r.hub.close());
	r.base = () => `http://127.0.0.1:${r.hub.port}`;
	r.put = id => fetch(`${r.base()}/agent/${id}`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "w", named: true, cwd: phiHome, busy: true, messages: [] }) });
	r.send = (id, cid) => fetch(`${r.base()}/api/sessions/${id}/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ cid, text: cid }) }).then(x => x.json());
	r.poll = async id => (await fetch(`${r.base()}/agent/${id}/next?wait=0`, { headers: auth }).then(x => x.json())).prompts.map(p => p.cid);
	r.restart = async ids => { await r.hub.close(); r.hub = await startRemoteHub({ token, port: 0, home: phiHome, phiHome }); for (const id of ids) await r.put(id); };
	return r;
}

test("outbox across hub restarts: at most once, in send order", async t => {
	const r = await rig(t);
	let run = 0;
	class Send { constructor(retry) { this.retry = retry; }
		check(m) { return !this.retry || m.sent.length > 0; }
		async run(m) {
			const cid = this.retry ? m.sent[m.sent.length - 1 - this.retry % m.sent.length] : `cid-${m.id}-${String(m.sent.length).padStart(4, "0")}`;
			if (!this.retry) m.sent.push(cid);
			assert.equal((await r.send(m.id, cid)).queued, true);
		}
		toString() { return this.retry ? `retry(${this.retry})` : "send"; } }
	class Poll { check() { return true; } async run(m) { m.got.push(...await r.poll(m.id)); } toString() { return "poll"; } }
	// A handover: the Mac drained its queue first (a queued prompt left in the old process is a loss, not a duplicate).
	class Restart { check() { return true; } async run(m) { m.got.push(...await r.poll(m.id)); await r.restart([m.id]); } toString() { return "restart"; } }
	const cmds = [fc.constant(new Send(0)), fc.integer({ min: 1, max: 9 }).map(i => new Send(i)), fc.constant(new Poll()), fc.constant(new Restart())];
	await checkAsync(fc.asyncProperty(fc.commands(cmds, { maxCommands: 14 }), async seq => {
		const m = { id: `s${++run}`, sent: [], got: [] };
		await r.put(m.id);
		await fc.asyncModelRun(() => ({ model: m, real: {} }), seq);
		m.got.push(...await r.poll(m.id));
		assert.equal(new Set(m.got).size, m.got.length, `O1 at most once: ${m.got.join(" ")}`);
		const order = m.got.map(c => m.sent.indexOf(c));
		assert.deepEqual(order, [...order].sort((a, b) => a - b), "O2 send order");
	}), 40);
});

test("the cid window is the last 200 per session, and it survives a restart", async t => {
	const r = await rig(t);
	await r.put("w");
	const cid = i => `win-${String(i).padStart(4, "0")}`;
	for (let i = 0; i <= 200; i++) await r.send("w", cid(i));
	await r.restart(["w"]);
	assert.equal((await r.send("w", cid(1))).duplicate, true, "inside the window: still known after restart");
	assert.equal(Boolean((await r.send("w", cid(0))).duplicate), false, "outside the window: out of scope (Pi checks again)");
});
