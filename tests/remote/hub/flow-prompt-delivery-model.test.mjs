// @area relay/pins @speed commit
// @passes-on-base invariant check of existing delivery (426a0858, bce234a7); 12-10: own phiHome so cids do not persist in ~/.phi
// brook 2026-12-09 (refactor phase 5): invariants of phone -> Mac prompt delivery through the real hub, model-based
// (fast-check async commands): the phone sends (with a cid), retries the same cid any number of times, the session
// re-registers (PUT snapshot) and the Mac polls /next in any interleaving.
//  D1 exactly once: every cid the phone sent reaches Pi once, however many retries and snapshots came between;
//  D2 order: per session, prompts reach Pi in the order the phone first sent them;
//  D3 nothing is lost while the hub runs (a sent prompt is always in the next poll or an earlier one).
// Bound: the hub remembers the last 200 cids per session; a retry older than that is out of scope (the cid also
// travels to Pi, which checks it again).
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkAsync, fc } from "../../helpers/props.mjs";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const token = "model-token-1234567890";

test("prompt delivery: exactly once, in order, under retries, snapshots and polls", async t => {
	const home = await mkdtemp(join(tmpdir(), "phi-delivery-")); t.after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));
	const hub = await startRemoteHub({ token, port: 0, home, phiHome: home }); t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}` };
	let run = 0;

	class Send { constructor(retry) { this.retry = retry; }
		check(m) { return !this.retry || m.sent.length > 0; }
		async run(m, r) {
			const cid = this.retry ? m.sent[this.retry % m.sent.length] : `cid-${r.id}-${String(m.sent.length).padStart(4, "0")}`;
			if (!this.retry) m.sent.push(cid);
			const res = await fetch(`${base}/api/sessions/${r.id}/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ cid, text: cid }) }).then(x => x.json());
			assert.equal(res.queued, true);
			assert.equal(Boolean(res.duplicate), Boolean(this.retry), `${cid} duplicate flag`);
		}
		toString() { return this.retry ? `retry(${this.retry})` : "send"; } }
	class Snapshot { check() { return true; } async run(_m, r) { await r.put(); } toString() { return "snapshot"; } }
	class Poll { check() { return true; }
		async run(m, r) { const got = await fetch(`${base}/agent/${r.id}/next?wait=0`, { headers: auth }).then(x => x.json()); m.got.push(...got.prompts.map(p => p.cid)); }
		toString() { return "poll"; } }

	const cmds = [fc.constant(new Send(0)), fc.integer({ min: 1, max: 9 }).map(i => new Send(i)), fc.constant(new Snapshot()), fc.constant(new Poll())];
	await checkAsync(fc.asyncProperty(fc.commands(cmds, { maxCommands: 20 }), async seq => {
		const id = `s${++run}`, put = () => fetch(`${base}/agent/${id}`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "w", named: true, cwd: home, busy: true, messages: [] }) });
		await put();
		const m = { sent: [], got: [] };
		await fc.asyncModelRun(() => ({ model: m, real: { id, put } }), seq);
		await new Poll().run(m, { id });
		assert.deepEqual(m.got, m.sent, "D1+D2+D3: each sent cid once, in send order");
	}), 60);
});
