// @area tools @speed commit
// @passes-on-base 2027-01-01: an existing check of phi's own code, taken over from the add-on's tests; the code did not change
// brook 11-09 (typing lag): plugins read the session through core/session-cache.ts. A read of the whole session costs
// milliseconds in a long one, so each direct read is listed here with why it is not on a render or key path.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ALLOWED = {
	"plugins/core/session-cache.ts": "the memoized helper itself",
	"plugins/core/capabilities.ts": "restore on session_start / tree change",
	"plugins/core/tool.ts": "only when the user runs /tool restore",
	"plugins/core/tool-overrides.ts": "readOverrides has no callers in plugins/; not on a render path",
};
test("plugins read the session directly only at a listed place that is not a render", () => {
	const root = fileURLToPath(new URL("../../", import.meta.url));
	const read = /\.(getEntries|getBranch|getContextUsage)\??\.?\(|readFileSync\([^)]*(getSessionFile|jsonl\b)/;
	const found = readdirSync(`${root}plugins/`, { recursive: true }).map(f => `plugins/${f}`).filter(f => f.endsWith(".ts"))
		.filter(f => readFileSync(root + f, "utf8").split("\n").some(l => read.test(l) && !/^\s*(\/\/|\*)/.test(l)));
	assert.deepEqual(found.sort(), Object.keys(ALLOWED).sort(), "read through session-cache.ts, or list the file with its reason");
});
