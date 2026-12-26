// @area job/subagents @speed commit
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, utimesSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { autoLaunchAllowed, recordRegistered } from "../../plugins/core/launch-guard.ts";

const H = 3_600_000;
const fresh = t => { const d = mkdtempSync(join(tmpdir(), "phi-guard-")); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 5 })); return d; };
const pastList = (dir, ids, at) => { const f = join(dir, "registered.json"); writeFileSync(f, JSON.stringify({ ids })); utimesSync(f, at / 1000, at / 1000); };

test("reboot storm: repeated daemon rounds start 4u once, not once per round", t => {
  const dir = fresh(t), boot = Date.now() - 10 * H;
  const rounds = Array.from({ length: 50 }, (_, i) => autoLaunchAllowed("phi-foryou", { dir, boot, now: Date.now() + i * 15_000 }));
  assert.equal(rounds.filter(Boolean).length, 1, "50 rounds within the cooldown: one launch");
  const hourly = Array.from({ length: 50 }, (_, i) => autoLaunchAllowed("phi-foryou", { dir, boot, now: Date.now() + H + i * 60_000 }));
  assert.equal(hourly.filter(Boolean).length, 4, "at most one per 15 min");
});

test("right after a boot only sessions registered before it may start", t => {
  const dir = fresh(t), now = Date.now(), boot = now - 60_000;
  assert.equal(autoLaunchAllowed("phi-foryou", { dir, boot, now }), false, "no record: nothing starts");
  pastList(dir, ["phi-foryou"], boot - H);
  assert.equal(autoLaunchAllowed("other", { dir, boot, now }), false);
  assert.equal(autoLaunchAllowed("phi-foryou", { dir, boot, now }), true);
});

test("the first hub write after boot keeps the pre-boot list for the guard", t => {
  const dir = fresh(t), now = Date.now(), boot = now - 60_000;
  pastList(dir, ["phi-foryou"], boot - H);
  recordRegistered(["news-docs"], dir, boot);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "registered-at-shutdown.json"), "utf8")).ids, ["phi-foryou"]);
  recordRegistered(["news-docs", "x"], dir, boot);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "registered-at-shutdown.json"), "utf8")).ids, ["phi-foryou"], "later writes do not overwrite it");
  assert.equal(autoLaunchAllowed("phi-foryou", { dir, boot, now }), true);
});

test("loop sessions never auto-start", t => {
  const dir = fresh(t);
  assert.equal(autoLaunchAllowed("loop-546a09e3", { dir, boot: 1, now: Date.now() }), false);
  assert.equal(existsSync(join(dir, "auto-launches.json")), false);
});
// tools 2026-12-26 (Mac restart): on an orderly shutdown every Pi signs off, so the plain list shrinks to nothing just before
// the Mac goes down (12-03: "1 of 1 reopened"). Who left in the last two minutes before the hub's last sign of life counts as open.
test("the sessions before a boot include those that signed off as the Mac went down, not one closed long before", async () => {
  const { recordRegistered, sessionsBeforeBoot } = await import("../../plugins/core/launch-guard.ts");
  const dir = mkdtempSync(join(tmpdir(), "guard-left-")), min = 60_000, t = 1_000 * min, boot = t + 5 * min;
  const row = (id, more = {}) => ({ id, name: `n-${id}`, cwd: `/w/${id}`, ...more });
  const write = (rows, at) => { recordRegistered(rows, dir, 0, at); utimesSync(join(dir, "registered.json"), at / 1000, at / 1000); };
  write([row("closed"), row("a", { parent: "b", jobs: ["train"] }), row("b", { role: "desk" })], t - 60 * min);
  write([row("a", { parent: "b", jobs: ["train"] }), row("b", { role: "desk" })], t - 30 * min);
  write([row("a", { parent: "b", jobs: ["train"] }), row("b", { role: "desk" })], t);      // the minute's sign of life
  write([row("b", { role: "desk" })], t + 1_000);
  write([], t + 2_000);
  const before = sessionsBeforeBoot(dir, boot);
  assert.deepEqual(before.map(s => s.id).sort(), ["a", "b"]);
  assert.deepEqual(before.find(s => s.id === "a"), row("a", { parent: "b", jobs: ["train"] }), "with name, parent, folder and jobs");
  recordRegistered([row("new")], dir, boot, boot + min);
  assert.deepEqual(sessionsBeforeBoot(dir, boot).map(s => s.id).sort(), ["a", "b"], "the same after the hub's first write since the boot");
  assert.deepEqual(sessionsBeforeBoot(dir, Date.now() + 60 * min), [row("new")], "the next boot reads the newer list, never the older one");
});

test("a job that ended as the Mac went down is still told as cut; one that ended long before is not", async () => {
  const { sessionsBeforeBoot } = await import("../../plugins/core/launch-guard.ts");
  const dir = mkdtempSync(join(tmpdir(), "guard-")), T = 2_000_000_000_000, boot = T + 60_000, open = jobs => [{ id: "a", jobs }];
  recordRegistered(open(["train", "early"]), dir, 1, T - 600_000);
  recordRegistered(open(["train"]), dir, 1, T - 500_000); // "early" ended by itself
  recordRegistered(open([]), dir, 1, T - 2_000); // shutdown: the job dies first, then its Pi
  recordRegistered([], dir, 1, T);
  utimesSync(join(dir, "registered.json"), T / 1000, T / 1000);
  assert.deepEqual(sessionsBeforeBoot(dir, boot), [{ id: "a", jobs: ["train"] }]);
});

// tools 2026-12-26: a session brook ended stays ended. One closed just before a restart came back, taken for one the shutdown ended.
test("a session that was quit just before the Mac went down is not reopened; one the shutdown ended is", async () => {
  const { recordRegistered, sessionsBeforeBoot } = await import("../../plugins/core/launch-guard.ts");
  const { utimesSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "phi-quit-")), T = Date.now(), row = id => ({ id, name: id });
  recordRegistered([row("quit"), row("cut"), row("on")], dir, 1, T - 60_000);
  recordRegistered([row("cut"), row("on")], dir, 1, T - 30_000, ["quit"]);
  recordRegistered([row("on")], dir, 1, T - 5_000);
  utimesSync(join(dir, "registered.json"), (T - 5_000) / 1000, (T - 5_000) / 1000);
  assert.deepEqual(sessionsBeforeBoot(dir, T).map(s => s.id).sort(), ["cut", "on"]);
});
