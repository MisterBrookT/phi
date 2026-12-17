// @area tools @speed commit
// @passes-on-base the base check preloads this checkout's tests/helpers/hermetic.mjs (test-run.mjs HERMETIC), the code under test; red on 10569d5 with its own preload
// brook 2026-12-16: "point HOME, Pi's agent dir and PHI_HOME at ONE fresh temp dir per test process" (testing.md rule 2).
// Rule: under the test preload, os.homedir(), ~/.pi/agent (Pi's getAgentDir) and ~/.phi (phiHome) all sit in one fresh
// temp dir, never the user's real home. A file that must see the real paths tags its header with the real-paths tag (no preload).
import test from "node:test";
import assert from "node:assert/strict";
import { homedir, tmpdir, userInfo } from "node:os";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { phiHome } from "../../plugins/core/phi-home.ts";

const real = p => realpathSync(p);

test("HOME, the Pi agent dir and the phi home are one temp dir", () => {
	const home = homedir();
	assert.ok(real(home).startsWith(real(tmpdir())), `HOME ${home} is not under ${tmpdir()}`);
	assert.notEqual(home, userInfo().homedir);
	assert.equal(process.env.PI_CODING_AGENT_DIR, join(home, ".pi/agent"));
	assert.equal(phiHome(), join(home, ".phi"));
});

// brook 2026-12-18 (nightly 12-17 triage: 47.5k phi-test-home-* dirs piled up in TMPDIR): the preload removes the temp home
// it made when the test process exits, so no run leaves one behind.
test("the temp home the preload made is gone after the process exits", async () => {
	const { spawnSync } = await import("node:child_process");
	const { existsSync, mkdtempSync, rmSync } = await import("node:fs");
	const tmp = mkdtempSync(join(tmpdir(), "herm-exit-"));
	try {
		const env = { ...process.env, HOME: userInfo().homedir, TMPDIR: tmp };
		delete env.PI_CODING_AGENT_DIR; delete env.PHI_HOME; delete env.NODE_TEST_CONTEXT;
		const helper = join(import.meta.dirname, "../helpers/hermetic.mjs");
		const r = spawnSync(process.execPath, ["--import", helper, "-e", "require('fs').writeFileSync(process.env.HOME + '/x', 'y'); console.log(process.env.HOME)"], { env, encoding: "utf8" });
		const home = r.stdout.trim();
		assert.equal(r.status, 0, r.stderr);
		assert.ok(home.includes("phi-test-home-"), home);
		assert.equal(existsSync(home), false, `${home} left behind`);
	} finally { rmSync(tmp, { recursive: true, force: true }); }
});
