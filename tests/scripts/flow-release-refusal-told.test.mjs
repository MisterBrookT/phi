// @area health @speed pr
// tools 2027-01-02: phi alone must tell the owner of a refused release before the add-on drops its own watch. The real release.mjs refuses
// in a scratch home, the real alert reads that phi.db, a real server hands the message on, and a real Pi session writes it to its file.
// It found a lost message: see tests/remote/session/flow-two-messages-at-once.test.mjs.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { readConfig } from "../../plugins/core/config.ts";
import { startReleaseAlerts } from "../../plugins/remote/hub/release-alerts.ts";
import registerRemote from "../../plugins/remote/index.ts";
import { piSession, say } from "../helpers/pi-session.mjs";
import { releaseRig } from "../helpers/release-rig.mjs";
import { sessionHub } from "../helpers/session-hub.mjs";

test("a refused release is told once to the session named in the config, and once more when a later release is good", async t => {
	const r = releaseRig(t, { alerts: { on: true, session: "owner" } }), was = process.env.PHI_HOME;
	process.env.PHI_HOME = r.home; t.after(() => { process.env.PHI_HOME = was; });
	const dir = join(dirname(r.home), "sessions"), tokenPath = join(r.home, "token"); mkdirSync(dir);
	let ctx;
	const { port } = await sessionHub(t, tokenPath, { transports: [], phiHome: r.home, plugins: [c => { ctx = c; return {}; }] });
	const sessionManager = SessionManager.create(dirname(r.home), dir);
	const h = await piSession(t, () => say("ok"), { sessionManager, extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [], home: r.home })] });
	h.session.setSessionName("owner"); await h.session.prompt("/rc"); await h.session.prompt("hello");
	await t.waitFor(() => assert.ok(ctx.liveSessions().some(s => s.name === "owner")), { timeout: 10_000 });
	/** What phi said, from the session's file on disk. */
	const told = () => readFileSync(sessionManager.getSessionFile(), "utf8").trim().split("\n").map(l => JSON.parse(l).message).filter(m => m?.role === "user")
		.map(m => typeof m.content === "string" ? m.content : m.content.map(c => c.text ?? "").join("")).filter(x => x.includes("phi (") && !x.includes("phi (watch)"));
	const alerts = startReleaseAlerts({ config: () => readConfig().release.alerts, ctx: () => ctx, everyMs: 1e8, night: async () => undefined, woke: () => 0 });
	t.after(() => alerts.stop());
	const holds = n => t.waitFor(() => assert.equal(told().length, n), { timeout: 10_000 });

	let o = r.run(0); assert.equal(r.live(), r.id(), o.out); const good = r.live();
	await alerts.look(); assert.deepEqual(told(), [], "a good release is not news");
	r.commit(r.pkg, { a: "1" }); const bad = r.id();
	o = r.run(1); assert.equal(o.code, 1); assert.equal(r.live(), good, "refused: the release before stays live");
	await alerts.look(); await holds(1);
	assert.ok(told()[0].includes("phi (refused): release ") && told()[0].includes("was refused") && told()[0].includes("step x: broken"), told()[0]);
	r.run(0); await alerts.look(); await alerts.look();
	r.commit(r.pkg, { a: "2" }); o = r.run(0); assert.equal(r.live(), r.id(), o.out); assert.notEqual(r.live(), bad);
	await alerts.look(); await holds(2);
	assert.match(told()[1], /phi \(refused\): over/, "nothing between the two: the refusal was told once");
});
