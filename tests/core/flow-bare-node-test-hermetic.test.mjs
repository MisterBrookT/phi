// @area tools @speed commit
// brook 2026-12-15: "Find the cause of 8 local test failures that also fail on origin/main ... unexplained red must not stay."
// Rule: under a bare `node --test` (no test-run preload), the base never finds this Mac's Pi settings `packages`
// (~/.phi/live/personal): 6 files went red locally only because the personal plugins were loaded. PHI_PACKAGES still wins.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const installed = new URL("../../plugins/core/installed.ts", import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), "phi-bare-"));
const agent = join(tmp, "agent"), extra = join(tmp, "personal");
mkdirSync(agent); mkdirSync(extra); writeFileSync(join(extra, "package.json"), JSON.stringify({ name: "phi-personal" }));
writeFileSync(join(agent, "settings.json"), JSON.stringify({ packages: [extra] }));
writeFileSync(join(tmp, "roots.test.mjs"), `import test from "node:test"; import { packageRoots } from ${JSON.stringify(installed)};
test("roots", () => { console.log("ROOTS=" + JSON.stringify(packageRoots())); });`);

const roots = env => {
	const e = { ...process.env, PI_CODING_AGENT_DIR: agent, ...env }; delete e.PHI_PACKAGES; delete e.NODE_TEST_CONTEXT;
	if (env.PHI_PACKAGES !== undefined) e.PHI_PACKAGES = env.PHI_PACKAGES;
	const r = spawnSync(process.execPath, ["--test", "--test-reporter=spec", join(tmp, "roots.test.mjs")], { env: e, encoding: "utf8" });
	return JSON.parse(/ROOTS=(\[.*\])/.exec(r.stdout + r.stderr)?.[1] ?? "null");
};

test("a bare node --test never loads the packages in this Mac's Pi settings", () => {
	assert.equal(roots({}).length, 1, "the base alone");
});

test("PHI_PACKAGES still names packages under node --test", () => {
	assert.deepEqual(roots({ PHI_PACKAGES: extra }).slice(1), [extra]);
});
