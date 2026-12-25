// @area relay/pins @speed commit
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseOttyPanes, reconcile, hubIdOf } from "../../../plugins/remote/mac/otty-reconcile.ts";

const otty = JSON.stringify({ command: "pane list", ok: true, data: [
  { id: "p_a", agent: "Pi", agent_session_id: "2026-10-26T03-28-31-284Z_01a17640-photo", agent_state: "idle", process: "photo-brighten", cwd: "/u" },
  { id: "p_b", agent: "Pi", agent_session_id: "2026-10-10T11-34-34-634Z_phi-foryou", agent_state: "processing", process: "for-you", cwd: "/u" },
  { id: "p_c", agent: "Pi", agent_session_id: "2026-10-27T15-48-30-004Z_loop-546a09e3", agent_state: "awaiting", process: "news-docs", cwd: "/m" },
  { id: "p_d", agent: "Claude Code", agent_session_id: "0b5ab8b1", agent_state: "error", process: "phi-app", cwd: "/p" },
  { id: "p_e", agent: "", agent_session_id: "", agent_state: "", process: "fish", cwd: "/" },
] });

test("Otty JSONL basenames map to hub ids; every agent pane parses (only Pi panes are listed as unregistered)", () => {
  assert.equal(hubIdOf("2026-10-15T09-45-53-909Z_01a13ef4-33f4"), "01a13ef4-33f4");
  const panes = parseOttyPanes(otty);
  assert.deepEqual(panes.map(p => [p.sessionId, p.state]), [["01a17640-photo", "idle"], ["phi-foryou", "processing"], ["loop-546a09e3", "awaiting"], ["0b5ab8b1", "idle"]]);
  assert.deepEqual(parseOttyPanes("not json"), []);
});

test("unregistered Pi pane is shown, gone entry is dead then dropped after grace", () => {
  const panes = parseOttyPanes(otty);
  const r1 = reconcile(["phi-foryou", "loop-546a09e3", "gone-1"], panes, 1000, {}, 60_000);
  assert.deepEqual(r1.unregistered.map(p => p.name), ["photo-brighten"]);
  assert.deepEqual(r1.states, { "phi-foryou": "processing", "loop-546a09e3": "awaiting", "gone-1": "dead" });
  assert.deepEqual(r1.drop, []);
  const r2 = reconcile(["phi-foryou", "loop-546a09e3", "gone-1"], panes, 61_000, r1.missingSince, 60_000);
  assert.deepEqual(r2.drop, ["gone-1"]);
});

test("a session that comes back is no longer dead; Otty failure changes nothing", () => {
  const panes = parseOttyPanes(otty);
  const r1 = reconcile(["01a17640-photo-x"], [], 0, {});
  assert.equal(r1.states["01a17640-photo-x"], "dead");
  const back = reconcile(["01a17640-photo"], panes, 10, r1.missingSince);
  assert.equal(back.states["01a17640-photo"], "idle");
  assert.deepEqual(back.missingSince, {});
  const down = reconcile(["a", "b"], null, 999_999, { a: 0 });
  assert.deepEqual(down.drop, []); assert.deepEqual(down.states, {});
});

// Rule (brook 11-17): 'one behaviour on Mac or away': a session with no Otty pane is judged the same wherever it was
// started; one that still talks to the hub (connected) is alive, one that does not is dropped after the grace.
test("11-17 brook: 'one behaviour on Mac or away': no pane + live hub connection is alive, whoever started it", () => {
  const r = reconcile(["phone-1"], [], 10 ** 9, { "phone-1": 0 }, 1, id => id === "phone-1");
  const gone = reconcile(["phone-2"], [], 10 ** 9, { "phone-2": 0 }, 1, () => false);
  assert.deepEqual(gone.drop, ["phone-2"], "silent and paneless: dropped like any session");
  assert.deepEqual(r.drop, []); assert.equal(r.states["phone-1"], undefined);
});

// brook 11-24: "retire the auto-close service, some sessions just got removed". The sync has no way to stop a Pi or close a pane.
test("sync tick only reports: Otty panes the hub lacks are listed, Otty down changes nothing, no kill or close in the code", async () => {
  const { ottySyncTick } = await import("../../../plugins/remote/mac/otty-sync.ts");
  const r = await ottySyncTick({ otty: async () => otty, now: () => 0 }, ["phi-foryou"], {});
  assert.deepEqual(r.unregistered.map(p => p.name), ["photo-brighten", "news-docs"]);
  const down = await ottySyncTick({ otty: async () => null, now: () => 10 ** 9 }, ["x"], { x: 0 });
  assert.deepEqual([down.unregistered, down.states, down.drop], [[], {}, []]);
  for (const f of ["otty-sync.ts", "otty-reconcile.ts"]) assert.doesNotMatch(readFileSync(new URL(`../../../plugins/remote/mac/${f}`, import.meta.url), "utf8"), /\.kill\(|SIGTERM|SIGKILL|"close"/, f);
});

test("hub shows unregistered Pi panes and dead labels in the session list", async t => {
  const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
  const { mkdtemp, rm } = await import("node:fs/promises"); const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "phi-otty-")); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  t.mock.timers.enable({ apis: ["setInterval"] });
  const token = "hub-token-1234567890abcdef";
  const hub = await startRemoteHub({ token, port: 0, home: dir, memoryRoot: join(dir, "hub"), ottySync: () => ({ otty: async () => otty, now: () => 0 }) });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  await fetch(`${base}/agent/phi-foryou`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "for-you", cwd: dir, busy: true, messages: [] }) });
  await fetch(`${base}/agent/gone`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "gone", cwd: dir, busy: false, messages: [] }) });
  t.mock.timers.tick(30_000); await new Promise(r => setImmediate(r)); await new Promise(r => setTimeout(r, 50));
  const list = await (await fetch(`${base}/api/sessions`, { headers: auth })).json();
  const by = Object.fromEntries(list.map(s => [s.id, s]));
  assert.equal(by["phi-foryou"].pane, "processing");
  assert.equal(by.gone.pane, undefined, "just heartbeated: never dead while connected");
  assert.equal(by["01a17640-photo"].unregistered, true);
  assert.equal(by["01a17640-photo"].name, "photo-brighten");
});

test("10-31: any agent pane counts (Claude Code too); a duplicate shell pane with the same name changes nothing; a live hub connection is never dead", () => {
  const otty = JSON.stringify({ data: [
    { id: "p_old", agent: null, process: "for-you", cwd: "/x" },
    { id: "p_live", agent: "Pi", agent_session_id: "2026-10-10T11-34-34-634Z_phi-foryou", process: "for-you", agent_state: "processing", cwd: "/x" },
    { id: "p_cc", agent: "Claude Code", agent_session_id: "0b5ab8b1-uuid", process: "phi-app", agent_state: "error", cwd: "/p" },
  ] });
  const panes = parseOttyPanes(otty);
  assert.equal(panes.length, 2);
  const live = new Set(["phi-foryou", "01a-phiapp", "01a-quiet"]);
  const names = { "phi-foryou": "for-you", "01a-phiapp": "phi-app", "01a-quiet": "quiet" };
  const r = reconcile(["phi-foryou", "01a-phiapp", "01a-quiet"], panes, 10 ** 9, { "01a-quiet": 0 }, 60_000, id => live.has(id), id => names[id]);
  assert.equal(r.states["phi-foryou"], "processing");
  assert.equal(r.states["01a-phiapp"], "idle", "matched by pane name while connected; an error state reads as idle");
  assert.equal(r.states["01a-quiet"], undefined, "connected, no pane: no label, never dead");
  assert.deepEqual(r.drop, []);
  assert.deepEqual(r.unregistered, [], "the Claude Code pane is claimed by phi-app, not listed twice");
});
