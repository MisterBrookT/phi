// @area tools @speed commit
// brook 2026-12-15: "under `node --test`, a missing PHI_HOME must fail loudly instead of falling back to the developer's real ~/.phi."
// Rule: core/phi-home.ts is the one resolver for the phi home. A bare `node --test` with no PHI_HOME that touches config or
// phi.db throws naming tests/helpers/hermetic.mjs; with PHI_HOME set it uses that and never reads the real ~/.phi.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const core = new URL("../../plugins/core/", import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), "phi-home-loud-"));
const fakeHome = join(tmp, "home"), poison = join(fakeHome, ".phi"), set = join(tmp, "set");
mkdirSync(poison, { recursive: true }); mkdirSync(set);
writeFileSync(join(poison, "config.json"), "{ poison: not json");
writeFileSync(join(tmp, "touch.test.mjs"), `import test from "node:test";
import { readConfig, configPath } from ${JSON.stringify(core + "config.ts")}; import { phiDbPath, kvSet } from ${JSON.stringify(core + "phidb.ts")};
test("touch", () => { console.log("CFG=" + configPath() + " DB=" + phiDbPath()); readConfig(); kvSet?.("probe", 1); });`);

const run = extra => {
	const e = { ...process.env, HOME: fakeHome, PHI_PACKAGES: "", ...extra }; delete e.NODE_TEST_CONTEXT; delete e.NODE_OPTIONS;
	if (!extra.PHI_HOME) delete e.PHI_HOME;
	return spawnSync(process.execPath, ["--test", "--test-reporter=spec", join(tmp, "touch.test.mjs")], { env: e, encoding: "utf8" });
};

test("a bare node --test without PHI_HOME fails loudly, naming the hermetic helper", () => {
	const r = run({});
	assert.notEqual(r.status, 0);
	assert.match(r.stdout + r.stderr, /PHI_HOME is not set under node --test: load tests\/helpers\/hermetic\.mjs/);
	assert.ok(!existsSync(join(poison, "phi.db")), "never touched the real ~/.phi");
});

test("with PHI_HOME set it uses that home and never reads ~/.phi", () => {
	const r = run({ PHI_HOME: set });
	assert.equal(r.status, 0, r.stdout + r.stderr);
	assert.match(r.stdout, new RegExp(`CFG=${join(set, "config.json")} DB=${join(set, "phi.db")}`));
	assert.ok(!existsSync(join(poison, "phi.db")));
});
