// @area relay/pins @speed pr
// tools 2026-12-26: "notifyChanges asks readMacIdleMs before it knows whether there is anything to say. Work out agentEvents
// first; return when it is empty; only then ask macOS, and without blocking the hub. Unknown still counts as away. Keep the
// order of notifications; one event sends one push."
// The hub runs its real question to macOS; `ioreg` is a script of ours, first on the PATH, that notes each start.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const until = async (ok, what) => { for (const end = Date.now() + 10_000; !ok();) { if (Date.now() > end) assert.fail(`never: ${what}`); await new Promise(r => setTimeout(r, 10)); } };

/** A hub whose `ioreg` runs `script` ($N = how many times it was started). */
async function hubWith(t, script) {
  const dir = mkdtempSync(join(tmpdir(), "mac-idle-")), starts = join(dir, "starts"), done = join(dir, "done"), path = process.env.PATH, notes = [];
  writeFileSync(join(dir, "ioreg"), `#!/bin/sh\n[ "$1" = warm ] && exit 0\necho x >> "${starts}"\nN=$(grep -c x "${starts}")\nDIR="${dir}"\n${script}\n`); chmodSync(join(dir, "ioreg"), 0o755);
  // macOS checks a new script on its first run (0.4 s and more on a busy Mac); past the hub's 1 s that counts as "unknown".
  execFileSync(join(dir, "ioreg"), ["warm"]);
  process.env.PATH = `${dir}${delimiter}${path}`;
  const token = "t".repeat(40), push = { publicKey: async () => "k", count: async () => 1, subscribe: async () => {}, notify: async m => { notes.push(`${m.session} ${m.body}`); } };
  const hub = await startRemoteHub({ token, port: 0, push, phiHome: dir });
  t.after(async () => { process.env.PATH = path; await hub.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const put = async (id, body) => { const r = await fetch(`http://127.0.0.1:${hub.port}/agent/${id}`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ name: id, cwd: "/", messages: [], ...body }) }); assert.equal(r.status, 200); };
  return { dir, done, notes, put, started: () => existsSync(starts) ? readFileSync(starts, "utf8").trim().split("\n").length : 0 };
}
const idle = seconds => `echo '  "HIDIdleTime" = ${seconds}000000000'`;
const question = { id: "q1", question: "Allow?", options: [{ label: "Yes" }] };

test("a session update without an event starts no ioreg", async t => {
  const h = await hubWith(t, idle(3600));
  await h.put("s1", { busy: false });
  await h.put("s1", { busy: true, progress: "one" });
  await h.put("s1", { busy: true, progress: "two", messages: [{ role: "assistant", text: "hi" }] });
  assert.equal(h.started(), 0);
  await h.put("s1", { busy: false });
  await until(() => h.notes.length, "the push for the turn's end");
  assert.equal(h.started(), 1, "asked once, for the event");
});

test("at the Mac: no push", async t => {
  const h = await hubWith(t, `${idle(1)}\ntouch "$DIR/done"`);
  await h.put("s1", { busy: true }); await h.put("s1", { busy: false });
  await until(() => existsSync(h.done), "ioreg answered");
  await new Promise(r => setTimeout(r, 200));
  assert.deepEqual(h.notes, []);
});

for (const [name, script] of [["away", idle(3600)], ["ioreg fails", "exit 1"], ["ioreg answers without an idle time", "echo nothing"]]) {
  test(`${name}: one event, one push`, async t => {
    const h = await hubWith(t, script);
    await h.put("s1", { busy: true }); await h.put("s1", { busy: false }); await h.put("s1", { busy: false, progress: "x" });
    await until(() => h.notes.length, "the push");
    await new Promise(r => setTimeout(r, 200));
    assert.deepEqual(h.notes, ["s1 Pi finished"]);
  });
}

test("a slow ioreg does not hold up the hub, and pushes keep the order of their events", async t => {
  // The first question is answered only once the file `go` is there, the later ones at once.
  const h = await hubWith(t, `echo $$ > "$DIR/pid-$N"\n[ "$N" = 1 ] && { I=0; while [ ! -e "$DIR/go" ] && [ $I -lt 60 ]; do sleep 0.01; I=$((I+1)); done; }\n${idle(3600)}\ntouch "$DIR/answered-$N"`);
  await h.put("s1", { busy: true }); await h.put("s2", { busy: true });
  await h.put("s1", { busy: false });
  await until(() => existsSync(join(h.dir, "pid-1")) && readFileSync(join(h.dir, "pid-1"), "utf8").trim(), "the first question");
  assert.doesNotThrow(() => process.kill(Number(readFileSync(join(h.dir, "pid-1"), "utf8")), 0), "the hub answered s1 while ioreg was still running");
  await h.put("s2", { busy: true, question });
  await until(() => existsSync(join(h.dir, "answered-2")), "the second question's answer");
  writeFileSync(join(h.dir, "go"), "");
  await until(() => h.notes.length === 2, "both pushes");
  assert.deepEqual(h.notes, ["s1 Pi finished", "s2 Pi has a question"]);
});
