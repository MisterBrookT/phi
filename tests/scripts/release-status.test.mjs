// @area relay/pins @speed commit
// The gate used to hide a new candidate when only the commit changed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kvSet } from "../../plugins/core/phidb.ts";
import { recordCandidate, releaseStatus, watchResult } from "../../plugins/core/release-status.ts";

test("status follows the target, not a normalized reason, and a watch proves only its own flip", t => {
	const home = mkdtempSync(join(tmpdir(), "release-status-"));
	t.after(() => rmSync(home, { recursive: true, force: true }));
	const link = join(home, "live"), point = sha => {
		const dir = join(home, sha);
		mkdirSync(dir, { recursive: true });
		symlinkSync(dir, link);
	};
	point("a");
	const why = "active; next flip after 17:15";
	assert.equal(recordCandidate(home, "a", "b", why), true);
	assert.equal(recordCandidate(home, "a", "b", why), false);
	assert.equal(recordCandidate(home, "a", "c", why), true);
	assert.equal(releaseStatus(home).candidate, "c");
	assert.equal(releaseStatus(home).reason, why);
	assert.equal(recordCandidate(home, "a", "c", "active; next flip after 18:00"), true);
	assert.equal(releaseStatus(home).reason, "active; next flip after 18:00");
	assert.equal(recordCandidate(home, "a", "c", "load 40.1 over 2 x 10 CPUs"), true);
	assert.equal(recordCandidate(home, "a", "c", "load 42.0 over 2 x 10 CPUs"), false);
	unlinkSync(link); point("c");
	assert.equal(releaseStatus(home).candidate, "");
	assert.equal(releaseStatus(home).stability, "unknown");
	watchResult(home, "c", "awaiting stability");
	assert.equal(releaseStatus(home).stability, "awaiting stability");
	watchResult(home, "c", "stable");
	assert.equal(releaseStatus(home).stability, "stable");
	unlinkSync(link); point("a");
	kvSet("release-held", "c", home);
	assert.equal(releaseStatus(home).held, "c");
	assert.notEqual(releaseStatus(home).stability, "stable");
	unlinkSync(link); point("c");
	assert.notEqual(releaseStatus(home).stability, "stable");
});
