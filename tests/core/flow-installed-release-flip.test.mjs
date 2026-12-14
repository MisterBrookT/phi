// @area tools @speed commit
// brook 2026-12-12: "sessions kairos and phi, both with background jobs, auto-reloaded IN PLACE onto release 7cb5d902
// (the plugin move). After that, their remote, subagent and foryou plugins were not loaded."
// Rule: a session that reloads in place (it keeps its process: background jobs or helpers running) onto a new release
// behind ~/.phi/live loads the new release's plugin parts, even when a plugin moved between packages. require's realpath
// cache lives for the process, so a part found under ~/.phi/live was loaded from the old release (ENOENT for a moved one).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { installed } from "../../plugins/core/installed.ts";

/** A fixture release: one package whose plugins/<name>/config.ts exports `config = { name }`. */
function release(home, id, plugin) {
	const dir = join(home, "releases", id, "plugins", plugin);
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(home, "releases", id, "package.json"), JSON.stringify({ name: `fixture-${id}` }));
	writeFileSync(join(dir, "config.ts"), `export const config = { name: ${JSON.stringify(plugin)} };\n`);
	return join(home, "releases", id);
}

test("an in-place reload across a release flip loads the new release's moved plugin parts", t => {
	const home = mkdtempSync(join(tmpdir(), "phi-flip-"));
	t.after(() => rmSync(home, { recursive: true, force: true }));
	const live = join(home, "live");
	symlinkSync(release(home, "before", "background"), live);
	assert.deepEqual(installed("config.ts", "config", [live]).map(c => c.name), ["background"]);
	const after = release(home, "after", "subagents");
	rmSync(live); symlinkSync(after, live);
	assert.deepEqual(installed("config.ts", "config", [live]).map(c => c.name), ["subagents"]);
});
