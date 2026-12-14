// @area tools @speed commit
// Test screenshots and scratch output (.shots/) are local only: ignored by .gitignore and never tracked, so a test run
// leaves the working tree clean.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const root = new URL("../..", import.meta.url).pathname;

test(".shots/ is ignored and nothing under it is tracked", () => {
	assert.equal(execFileSync("git", ["-C", root, "ls-files", ".shots"], { encoding: "utf8" }).trim(), "");
	assert.doesNotThrow(() => execFileSync("git", ["-C", root, "check-ignore", "-q", ".shots/x.png"]));
});
