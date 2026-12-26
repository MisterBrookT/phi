// @area relay/pins @speed commit
// tools 2026-12-26 (Mac restart): "Same names, parents and order; tell each session which jobs were cut."
// Rule: the hub tells its open sessions with name, current lead, role, folder and what would be cut, when that changes and
// once a minute; a helper is not an open session, its lead has it as cut work.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kvSet } from "../../../plugins/core/phidb.ts";
import { openSessionsRecorder } from "../../../plugins/remote/hub/session-tree.ts";

test("the open list has the lead set on the board, running jobs and helpers, and no helper as a session", t => {
	const home = mkdtempSync(join(tmpdir(), "open-list-")); t.after(() => rmSync(home, { recursive: true, force: true }));
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const seen = [], sessions = new Map([
		["a", { id: "a", name: "desk", role: "desk", cwd: "/a", parent: undefined }],
		["b", { id: "b", name: "ml", cwd: "/b", parent: "old", jobList: [{ state: "running", label: "job", command: "sleep 9" }, { state: "running", label: "wait 07:00", command: "x" }, { state: "completed", label: "gone", command: "y" }],
			helpers: [{ running: true, agent: "scout", task: "find it" }, { running: false, agent: "worker", task: "ended" }] }],
		["h", { id: "h", name: "helper", cwd: "/b", parent: "b", run: "r1" }],
	]);
	kvSet("session-parents", { b: "a" }, home);
	const tell = openSessionsRecorder(sessions, home, open => seen.push(open));
	tell(); tell();
	assert.equal(seen.length, 1, "nothing new, nothing told");
	assert.deepEqual(seen[0].map(s => [s.id, s.name, s.parent, s.role, s.cwd, s.jobs]), [["a", "desk", undefined, "desk", "/a", []], ["b", "ml", "a", undefined, "/b", ["sleep 9", "wait 07:00", "subagent scout: find it"]]]);
	kvSet("session-parents", { b: "" }, home); tell();
	assert.equal(seen.at(-1)[1].parent, undefined, "moved to the top level on the board");
	t.mock.timers.tick(61_000); tell();
	assert.equal(seen.length, 3, "a sign of life each minute");
});
