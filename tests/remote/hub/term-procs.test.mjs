// @area relay/pins @speed commit
// brook 2026-12-11 (plan): "worker sessions nest under the session that started them in the new page's sidebar."
// Rule: the sessions the terminal host lists are the most recently active ones (event file mtime), not the newest ids, and
// a listed session's parent is always listed too, so a long-lived session (started days ago) still gets its workers nested.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, utimesSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const r = mkdtempSync(join(tmpdir(), "term-procs-"));
process.env.STATE_EVENTS = r;
process.env.PHI_TERM_SESSIONS_MS = "0";
const { emit, pathOf } = await import("../../../state/index.ts");
const { piSessions } = await import("../../../plugins/remote/hub/term-procs.ts");
const old = Date.now() / 1000 - 86400 * 6;
const age = (id, s) => utimesSync(pathOf("session", id, r), s, s);
// 320 newer ids (ended), all touched a day ago: the old id-based window held only these.
for (let i = 0; i < 320; i++) { const id = `01b-${String(i).padStart(4, "0")}`; emit("session", id, "started", { root: r, ts: old, fields: { pid: 1, name: `w${i}` } }); emit("session", id, "ended", { root: r, ts: old }); age(id, old + 86400 * 5); }
// Long-lived sessions with the smallest ids: one still writing, one idle for days but parent of a fresh worker.
emit("session", "01a-main", "started", { root: r, ts: old, fields: { pid: process.pid, name: "phi" } });
emit("session", "01a-main", "busy", { root: r });
emit("session", "01a-kairos", "started", { root: r, ts: old, fields: { pid: process.pid, name: "kairos" } }); age("01a-kairos", old);
emit("session", "01c-worker", "started", { root: r, fields: { pid: process.pid, name: "worker", parent: "01a-kairos" } });

test("an old-id session with fresh events is listed", () => {
	const s = piSessions().find(x => x.id === "01a-main");
	assert.ok(s, "picked by recent activity, not by id");
	assert.equal(s.busy, true);
});

test("a listed worker's parent is listed even when it has been quiet for days", () => {
	assert.ok(piSessions().some(x => x.id === "01a-kairos"));
});

test("/api/term/meta lists the child and its parent row", async t => {
	const { startTermHost } = await import("../../../plugins/remote/hub/term-host.ts");
	const socket = join(r, "term.sock"), host = startTermHost({ socket });
	await host.ready;
	t.after(() => host.stop());
	const meta = await new Promise((ok, bad) => request({ socketPath: socket, path: "/meta" }, res => { let b = ""; res.on("data", d => { b += d; }); res.on("end", () => ok(JSON.parse(b))); }).on("error", bad).end());
	const ids = meta.sessions.map(s => s.id);
	assert.equal(meta.sessions.find(s => s.id === "01c-worker")?.parent, "01a-kairos");
	assert.ok(ids.includes("01a-kairos"), "the parent row is there for the sidebar to nest under");
});
