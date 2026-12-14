// @area relay/pins @speed commit
// brook 11-10: "bug is limitless, make our whole repo structure easy to diagnose and fix, don't make everything together, make each part clear."
// plugins/remote is split by job; each subfolder says what it owns, and only index.ts stays flat.
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readdirSync } from "node:fs";
const root = new URL("../../plugins/remote/", import.meta.url).pathname;
test("plugins/remote: every job folder has README.md and no loose code files besides index.ts", () => {
	for (const d of ["hub", "transports", "session", "files", "mac", "push", "web"]) assert.ok(existsSync(root + d + "/README.md"), d);
	assert.deepEqual(readdirSync(root).filter(f => /\.(ts|swift|html)$/.test(f)), ["index.ts"]);
});
