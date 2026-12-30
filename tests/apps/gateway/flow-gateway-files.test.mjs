// @area tools @speed commit
// @passes-on-base 2026-12-30 only a name changed: mackit runs these files now, not svkit; the check is the same
// brook 2026-12-28: the gateway's code is maintained in phi; which logins it uses and which machines it serves stay out of this public repo.
// The rules are in the test_*.py files next to this one; a release must carry the files, and nothing private with them.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { accessSync, constants, cpSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = join(import.meta.dirname, "../../.."), dir = join(root, "apps/gateway"), files = readdirSync(dir).filter(f => /\.(py|sh)$/.test(f));

test("the gateway's own tests pass with plain python3", () => {
	const r = spawnSync("python3", [join(import.meta.dirname, "run.py")], { encoding: "utf8" });
	assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, / 0 failed/);
});

test("the package carries every file mackit runs, and only plain Python", () => {
	assert.ok(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).files.includes("apps/gateway"));
	assert.deepEqual(files.sort(), ["awake.py", "in_use.py", "run.sh", "usage.py"]);
	accessSync(join(dir, "run.sh"), constants.X_OK);
});

test("generic: no machine, no login copy, no path of a checkout and nothing that looks like a key", () => {
	for (const f of [...files, "README.md"]) assert.doesNotMatch(readFileSync(join(dir, f), "utf8"), /dgx|refresh.?token|keychain|workspace\/|\bsk-[A-Za-z0-9]{8}/i, f);
});

test("running them writes nothing next to them: they run from a release folder", () => {
	const copy = mkdtempSync(join(tmpdir(), "gateway-files-")); for (const f of files) cpSync(join(dir, f), join(copy, f));
	assert.equal(spawnSync("python3", ["-c", `import runpy; runpy.run_path(${JSON.stringify(join(copy, "in_use.py"))})`]).status, 0);
	assert.deepEqual(readdirSync(copy).sort(), [...files].sort());
});
