// @area relay/pins @speed commit
// @passes-on-base tools 2026-12-26 (Mac restart): the old rules "Otty down = nothing" and "never twice per boot" were the fault; replaced below
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultReopenDeps, reopenAfterBoot } from "../../../plugins/remote/mac/reopen.ts";

const BOOT = 1_000_000_000;
/** A Mac that booted at BOOT with `rows` open before it. `alive` = the Pis running now; every wait moves the clock. */
function mac(t, rows, more = {}) {
  const dir = mkdtempSync(join(tmpdir(), "reopen-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const f = join(dir, "registered.json"), at = BOOT - 60_000;
  writeFileSync(f, JSON.stringify({ at, ids: rows.map(r => r.id), sessions: rows })); utimesSync(f, at / 1000, at / 1000);
  const m = { dir, alive: new Set(), opened: [], tabs: [], log: [], now: BOOT + 30_000, load: 1, slept: 0 };
  m.deps = { dir, boot: BOOT, mode: () => "reopen", now: () => m.now, sleep: async ms => { m.now += ms; m.slept += ms; }, load: () => m.load,
    live: async () => m.alive, file: id => ({ file: `/s/x_${id}.jsonl`, cwd: `/w/${id}` }),
    start: async s => { assert.ok(!m.alive.has(s.id), `two Pis for ${s.id}`); m.opened.push(s); m.alive.add(s.id); }, tab: async s => { m.tabs.push(s.id); }, log: l => m.log.push(l), ...more };
  return m;
}
const ids = m => m.opened.map(s => s.id);

test("every session comes back once with its name, lead and cut jobs; leads start before the sessions they lead", async t => {
  const m = mac(t, [{ id: "c", name: "kairos", parent: "b", jobs: ["wait 07:00"] }, { id: "b", name: "ml", parent: "a", role: "meta" }, { id: "a", name: "desk", role: "desk" }, { id: "z", parent: "gone" }]);
  await reopenAfterBoot(m.deps);
  assert.deepEqual(ids(m), ["a", "z", "b", "c"]);
  const c = m.opened[3];
  assert.deepEqual([c.name, c.parent, c.cwd, c.file, c.jobs], ["kairos", "b", "/w/c", "/s/x_c.jsonl", ["wait 07:00"]]);
  assert.deepEqual(m.tabs, ids(m));
  await reopenAfterBoot(m.deps);
  assert.equal(m.opened.length, 4, "a second hub start in the same boot opens nothing more");
});

test("a hub killed halfway: the next one opens the rest, also when the kill came between a start and its note", async t => {
  const rows = ["a", "b", "c", "d"].map(id => ({ id })), m = mac(t, rows);
  const start = m.deps.start;
  await assert.rejects(reopenAfterBoot({ ...m.deps, start: async s => { await start(s); if (s.id === "b") throw Object.assign(new Error("killed"), { killed: true }); }, log: l => { if (/killed/.test(l)) throw new Error("killed"); } }));
  assert.deepEqual(ids(m), ["a", "b"]);
  await reopenAfterBoot(m.deps);
  assert.deepEqual(ids(m), ["a", "b", "c", "d"]);
});

test("the Mac restarts again halfway: the sessions not opened yet still come back after the second boot", async t => {
  const m = mac(t, [{ id: "a" }, { id: "b", name: "blog" }, { id: "c" }]), start = m.deps.start;
  await assert.rejects(reopenAfterBoot({ ...m.deps, start: async s => { if (s.id === "b") throw new Error("killed"); await start(s); }, log: l => { if (/killed/.test(l)) throw new Error("killed"); } }));
  const boot = m.now + 60_000, at = m.now, f = join(m.dir, "registered.json");
  writeFileSync(f, JSON.stringify({ at, ids: ["a"], sessions: [{ id: "a" }] })); utimesSync(f, at / 1000, at / 1000);
  m.alive.clear(); m.opened.length = 0; m.now = boot + 30_000;
  await reopenAfterBoot({ ...m.deps, boot });
  assert.deepEqual(ids(m), ["a", "b", "c"]); assert.equal(m.opened[1].name, "blog");
});

test("a session brook closed after it came back stays closed at the next hub start", async t => {
  const m = mac(t, [{ id: "a" }, { id: "b" }]);
  await reopenAfterBoot(m.deps); m.alive.delete("a");
  await reopenAfterBoot(m.deps);
  assert.deepEqual(ids(m), ["a", "b"]);
});

test("Otty never answers: every Pi still starts; the tabs are tried again for a while", async t => {
  let asked = 0; const m = mac(t, [{ id: "a" }, { id: "b" }], { tab: async () => { asked++; throw new Error("no window"); } });
  await reopenAfterBoot(m.deps);
  assert.deepEqual(ids(m), ["a", "b"]); assert.ok(asked > 4);
  let n = 0; const late = mac(t, [{ id: "a" }, { id: "b" }]); const tab = late.deps.tab;
  await reopenAfterBoot({ ...late.deps, tab: async s => { if (n++ < 5) throw new Error("no window"); await tab(s); } });
  assert.deepEqual(late.tabs.sort(), ["a", "b"]);
});

test("high load delays the starts, but for a bounded time in all", async t => {
  const m = mac(t, Array.from({ length: 17 }, (_, i) => ({ id: `s${i}` }))); m.load = 158;
  await reopenAfterBoot(m.deps);
  assert.equal(m.opened.length, 17); assert.ok(m.slept <= 15 * 60_000, `${m.slept} ms`);
});

test("one that another starter opened, or is just opening, is not opened twice", async t => {
  const m = mac(t, [{ id: "a" }, { id: "b" }]); m.alive.add("a");
  writeFileSync(join(m.dir, "auto-launches.json"), JSON.stringify({ b: m.now - 5_000 }));
  const sleep = m.deps.sleep; m.deps.sleep = async ms => { await sleep(ms); m.alive.add("b"); };
  await reopenAfterBoot(m.deps);
  assert.deepEqual(ids(m), []);
});

test("one failed start is tried again and does not stop the others; a session without a file is named and left out", async t => {
  let n = 0; const m = mac(t, [{ id: "a" }, { id: "gone" }, { id: "b" }]); const { start, file } = m.deps;
  await reopenAfterBoot({ ...m.deps, file: id => id === "gone" ? undefined : file(id), start: async s => { if (s.id === "a" && n++ === 0) throw new Error("tmux not up"); await start(s); } });
  assert.deepEqual(ids(m).sort(), ["a", "b"]); assert.ok(m.log.some(l => /gone.*no session file/.test(l)));
});

test("start empty: nothing opens, also after the setting changes later in the same boot; by hand it still can", async t => {
  const m = mac(t, [{ id: "a" }]);
  await reopenAfterBoot({ ...m.deps, mode: () => "empty" });
  await reopenAfterBoot(m.deps);
  assert.deepEqual(ids(m), []);
  await reopenAfterBoot({ ...m.deps, byHand: true });
  assert.deepEqual(ids(m), ["a"]);
  assert.ok(JSON.parse(readFileSync(join(m.dir, "reopened.json"), "utf8")).done.includes("a"));
});

test("by hand opens again what is not running, and never one that is", async t => {
  const m = mac(t, [{ id: "a" }, { id: "b" }]);
  await reopenAfterBoot(m.deps); m.alive.delete("b");
  await reopenAfterBoot({ ...m.deps, byHand: true });
  assert.deepEqual(ids(m), ["a", "b", "b"]);
});

test("the same boot stays the same when macOS moves its boot time by seconds, also for the note an older phi wrote", async t => {
  // Seen 12-26: kern.boottime was 1796723001 on 12-08 and 1796722997 on 12-26, one boot; the 12-08 sessions would have come back.
  for (const shift of [-4000, 90_000]) {
    const m = mac(t, [{ id: "a" }, { id: "b" }]);
    await reopenAfterBoot({ ...m.deps, bootId: "one" });
    m.alive.clear();
    await reopenAfterBoot({ ...m.deps, bootId: "one", boot: BOOT + shift });
    assert.deepEqual(ids(m), ["a", "b"], `boot time moved by ${shift} ms`);
  }
  const old = mac(t, [{ id: "a" }]);
  writeFileSync(join(old.dir, "reopened.json"), JSON.stringify({ boot: BOOT + 4000, at: BOOT + 1_600_000 }));
  await reopenAfterBoot({ ...old.deps, bootId: "one" });
  assert.deepEqual(ids(old), [], "an older phi was done with this boot");
  await reopenAfterBoot({ ...old.deps, bootId: "two", boot: BOOT + 9_000_000 });
  assert.deepEqual(ids(old), ["a"], "the next boot reopens");
});

test("a hub killed before the Otty tabs were made: the next one makes the missing ones, each once", async t => {
  // Seen in the scratch restart of 12-26: 17 sessions back, 10 tabs; the 7 opened before the kill had none.
  const m = mac(t, ["a", "b", "c"].map(id => ({ id }))), { start, tab } = m.deps;
  const dies = l => { if (/killed/.test(l)) throw new Error("killed"); };
  await assert.rejects(reopenAfterBoot({ ...m.deps, log: dies, start: async s => { if (s.id === "c") throw new Error("killed"); await start(s); } }));
  assert.deepEqual([ids(m), m.tabs], [["a", "b"], []]);
  let n = 0;
  await assert.rejects(reopenAfterBoot({ ...m.deps, tab: async s => { if (n++) throw new Error("no window"); await tab(s); }, sleep: async ms => { if (ms > 5_000) throw new Error("killed"); } }));
  assert.deepEqual([ids(m), m.tabs], [["a", "b", "c"], ["a"]]);
  await reopenAfterBoot(m.deps);
  await reopenAfterBoot(m.deps);
  assert.deepEqual([ids(m), m.tabs], [["a", "b", "c"], ["a", "b", "c"]]);
});

test("a session whose file is named after another id is found by the id in its first line, the newest file first", t => {
  // Seen at the restart of 12-26 13:58: the files of `tools` and `hub` carry the id of the session they were forked from.
  const dir = mkdtempSync(join(tmpdir(), "reopen-files-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "--w--")); mkdirSync(join(dir, "--x--"));
  const put = (sub, name, id, at) => { const f = join(dir, sub, name); writeFileSync(f, JSON.stringify({ type: "session", id, cwd: dir }) + "\n"); utimesSync(f, at, at); return f; };
  const plain = put("--w--", "2026_plain.jsonl", "plain", 10), forked = put("--w--", "2026_first.jsonl", "tools", 30);
  put("--x--", "2025_older.jsonl", "tools", 20); writeFileSync(join(dir, "--x--", "broken.jsonl"), "");
  const { file } = defaultReopenDeps({ boot: 1, dir, sessionsDir: dir });
  assert.deepEqual([file("plain")?.file, file("tools")?.file, file("gone")], [plain, forked, undefined]);
});
