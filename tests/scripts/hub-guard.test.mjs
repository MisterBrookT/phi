// @area tools @speed commit
// tools 12-20: the hub supervisor swap (phase 2, Rust) may land while brook sleeps, and the supervisor is what keeps the
// hub up. Rule: after the swap, a hub that does not answer /api/ping for `within` in a row is rolled back by itself (live
// to the release before, the bad one held, svkit given a fresh try, the stuck supervisor killed); a hub that answers, or
// is down only briefly, is left alone.
import "../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readlinkSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { guard, rollBackHub } from "../../scripts/hub-guard.mjs";

const clock = () => { let t = 0; return { now: () => t, sleep: async ms => { t += ms; } }; };

test("a hub down for `within` in a row is rolled back; a short drop or a healthy hub is not", async () => {
	const calls = [];
	const rollBack = async o => { calls.push(o.why); };
	// Down 10 s, then up: left alone.
	let c = clock();
	assert.equal(await guard({ port: 1, previous: "/r/a", withinMs: 60_000, forMs: 120_000, everyMs: 2_000, ...c, ping: async () => c.now() > 10_000, rollBack }), "ok");
	// Never up: rolled back once 60 s have passed without an answer.
	c = clock();
	assert.equal(await guard({ port: 1, previous: "/r/a", withinMs: 60_000, forMs: 900_000, everyMs: 2_000, ...c, ping: async () => false, rollBack }), "rolled back");
	assert.ok(c.now() >= 60_000 && c.now() < 70_000, `rolled back after ${c.now()} ms`);
	assert.equal(calls.length, 1);
	assert.match(calls[0], /no \/api\/ping answer for 6\d s/);
});

test("the rollback flips live to the release before, holds the bad one, clears svkit's give-up and kills the stuck supervisor", async () => {
	const home = mkdtempSync(join(tmpdir(), "guard-")), rel = join(home, "releases");
	for (const r of ["good", "bad"]) mkdirSync(join(rel, r, "plugins"), { recursive: true });
	symlinkSync(join(rel, "bad"), join(home, "live"));
	const services = join(home, "services.toml"); writeFileSync(services, "");
	const old = new Date(Date.now() - 3_600_000); utimesSync(services, old, old);
	const pidFile = join(home, "hub-supervisor.pid"); writeFileSync(pidFile, "4242");
	process.env.PHI_HUB_PIDFILE = pidFile;
	const killed = [];
	await rollBackHub({ previous: join(rel, "good"), phiHome: home, services, why: "test", kill: p => killed.push(p), isHub: p => p === 4242 });
	assert.equal(readlinkSync(join(home, "live")), join(rel, "good"));
	assert.throws(() => readlinkSync(join(home, "live.previous")), "the bad one is no rollback target");
	const { kvGet } = await import("../../plugins/core/phidb.ts");
	assert.equal(kvGet("release-held", "", home), "bad", "release.mjs --follow does not take the bad one again");
	const { at, ...row } = kvGet("release-rolled-back", null, home);
	assert.deepEqual(row, { release: "bad", to: "good", why: "test" }); assert.ok(Date.now() - at < 60_000);
	assert.ok(statSync(services).mtimeMs > old.getTime() + 1000, "services.toml touched: svkit clears a give-up on reload");
	assert.deepEqual(killed, [4242]);
	assert.equal(readFileSync(pidFile, "utf8"), "4242");
	// A recorded pid that is not a hub supervisor now (pid reuse) is never killed.
	killed.length = 0;
	await rollBackHub({ previous: join(rel, "good"), phiHome: home, services, why: "test", kill: p => killed.push(p), isHub: () => false });
	assert.deepEqual(killed, []);
	const { isHubCommand } = await import("../../scripts/hub-guard.mjs");
	assert.ok(isHubCommand("/opt/homebrew/bin/node /u/.phi/live/plugins/remote/hub/hub-service.ts"));
	assert.ok(isHubCommand("/u/.phi/bin/phi-hub-4de8ea1400a0d121 --pidfile x"));
	assert.ok(!isHubCommand("/usr/bin/vim phi-hub-notes"));
});

test("a release starts the guard only when the supervisor changes: apps/phi-hub's code, or added or gone", async () => {
	const { supervisorChanged } = await import("../../scripts/release.mjs");
	const d = mkdtempSync(join(tmpdir(), "supchg-")), mk = (n, src) => { const r = join(d, n); mkdirSync(join(r, "plugins"), { recursive: true }); if (src !== undefined) { mkdirSync(join(r, "apps/phi-hub/src"), { recursive: true }); writeFileSync(join(r, "apps/phi-hub/Cargo.toml"), "x"); writeFileSync(join(r, "apps/phi-hub/src/main.rs"), src); } return r; };
	const none = mk("none"), a = mk("a", "fn main(){}"), a2 = mk("a2", "fn main(){}"), b = mk("b", "fn main(){ }");
	assert.equal(await supervisorChanged(none, a), true, "first release with the Rust supervisor");
	assert.equal(await supervisorChanged(a, none), true, "a rollback to before it");
	assert.equal(await supervisorChanged(a, a2), false, "same code, another release");
	assert.equal(await supervisorChanged(a, b), true);
});

// tools 12-20 (fix to 18:55): marking the PR ready is minutes before the flip (CI, release gate, build, checks), so the
// quiet window is checked by release.mjs right before the flip of a supervisor-changing release, and the flip is held
// when brook came back or a workflow run started.
test("a supervisor swap flips only in a quiet window: no run moving, and brook idle (or, late, away from the keyboard)", async () => {
	const { supervisorWindowWhy } = await import("../../scripts/release-gate.mjs");
	const at = (h, m = 0) => new Date(2026, 11, 20, h, m).getTime(), min = 60_000;
	const base = { activeMin: 30, hidIdleMin: 15 };
	assert.equal(supervisorWindowWhy({ ...base, now: at(19), activeAt: at(19) - 40 * min, runAt: 0, hidIdleS: 0 }), "", "sessions quiet 40 min");
	assert.equal(supervisorWindowWhy({ ...base, now: at(19), activeAt: at(19) - 5 * min, runAt: 0, hidIdleS: 3600 }), "brook is active", "before 23:00 only the session files count");
	assert.equal(supervisorWindowWhy({ ...base, now: at(23, 30), activeAt: at(23, 29), runAt: 0, hidIdleS: 20 * 60 }), "", "late, agents busy, nobody at the keyboard");
	assert.equal(supervisorWindowWhy({ ...base, now: at(23, 30), activeAt: at(23, 29), runAt: 0, hidIdleS: 60 }), "brook is active", "late, at the keyboard");
	assert.equal(supervisorWindowWhy({ ...base, now: at(0, 30), activeAt: at(0, 29), runAt: 0, hidIdleS: 20 * 60 }), "", "after midnight still late");
	assert.equal(supervisorWindowWhy({ ...base, now: at(1, 30), activeAt: at(1, 29), runAt: 0, hidIdleS: 20 * 60 }), "brook is active", "after 01:00 the late rule ends");
	assert.equal(supervisorWindowWhy({ ...base, now: at(23, 30), activeAt: 0, runAt: at(23, 20), hidIdleS: 3600 }), "a workflow run is moving");
});
