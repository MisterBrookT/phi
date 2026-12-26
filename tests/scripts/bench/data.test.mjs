// @area tools @speed commit
// tools 2026-12-26 (mini bench): the same commit measured twice must agree, so the made-up sessions are the same bytes every
// time, and the very long session file is one Pi can open: one branch, compacted, of the asked size.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { snapshot, writeSessionFile } from "../../../scripts/bench/data.mjs";

test("a snapshot has the size of a long session's and never changes", () => {
	const a = JSON.stringify(snapshot(1, 7));
	assert.equal(a, JSON.stringify(snapshot(1, 7)));
	assert.ok(a.length > 400_000 && a.length < 1_300_000, `${a.length} bytes`);
});

test("the long session file has the asked size and Pi opens it from its last compaction", () => {
	const dir = mkdtempSync(join(tmpdir(), "phi-bench-")), files = ["a", "b"].map(n => join(dir, `${n}.jsonl`));
	const { size, entries } = writeSessionFile(files[0], dir, 12); writeSessionFile(files[1], dir, 12);
	assert.ok(size >= 12e6 && size < 13e6);
	assert.equal(readFileSync(files[0], "utf8"), readFileSync(files[1], "utf8"));
	const s = SessionManager.open(files[0]);
	assert.equal(s.getBranch().length, entries, "one branch");
	assert.ok(s.buildSessionContext().messages.length < entries / 2, "the context starts at the last compaction");
});
