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
