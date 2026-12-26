// @area tools @speed commit
// @passes-on-base over-tests 2026-12-25: cases removed only; the ones left are unchanged
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-21 (via 4u): "no patches on node_modules; either use upstream as-is or own the code in packages/."
// pi-subagents and pi-computer-use are Phi's own copies (plugins/subagents/backend, plugins/computer); pi-vcc stays a plain
// upstream dependency. Upgrades are a merge we choose, never automatic.
// Bug behind it: patched upstream packages broke on upgrade (209abd02).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../..", import.meta.url).pathname;
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

test("no patches/ folder, no patch scripts, no postinstall that edits node_modules", () => {
	assert.equal(existsSync(join(root, "patches")), false, "patches/ must not exist");
	assert.equal(pkg.scripts.postinstall, undefined);
	assert.deepEqual(readdirSync(join(root, "scripts")).filter(f => /patch/i.test(f)), []);
	assert.equal(existsSync(join(root, "plugins/core/patch-check.ts")), false);
	assert.ok(!pkg.files.includes("patches"));
});


test("no plugin, script or test reaches into node_modules/pi-subagents or the Pi-installed computer-use backend", () => {
	const files = d => readdirSync(join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(d, e.name)) : /\.(ts|mjs|js)$/.test(e.name) ? [join(d, e.name)] : []);
	const self = "tests/core/flow-no-patches.test.mjs";
	for (const f of [...files("plugins"), ...files("scripts"), ...files("tests")].filter(f => f !== self)) {
		const s = readFileSync(join(root, f), "utf8");
		assert.doesNotMatch(s, /node_modules\/pi-subagents|apply-pi-\w+-patch/, f);
	}
});

test("Pi is pinned to an exact version", () => {
	for (const p of ["@earendil-works/pi-coding-agent", "@earendil-works/pi-ai", "@earendil-works/pi-tui"]) assert.match(pkg.devDependencies[p], /^\d+\.\d+\.\d+$/, p);
});
