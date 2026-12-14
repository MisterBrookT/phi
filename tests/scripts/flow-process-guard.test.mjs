// @area background/subagents @speed commit
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const repo = new URL("../..", import.meta.url).pathname;
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();

/** A commit that changes plugins/ must change a test too. Returns the reason when it doesn't. */
export const missingTest = files => files.some(f => f.startsWith("plugins/")) && !files.some(f => /^tests\/|\.test\.m?[jt]s$/.test(f))
	? `touches plugins/ (${files.filter(f => f.startsWith("plugins/")).join(", ")}) with no test change` : undefined;

// Rule (brook 11-09): every behavior change comes with a test: a commit touching plugins/ adds or changes a test.
test("the last commit that touches plugins/ also changes a test (merges skipped)", t => {
	let parents;
	try { parents = git("rev-list", "--parents", "-n", "1", "HEAD").split(" ").length - 1; } catch { return t.skip("not a git checkout"); }
	if (parents !== 1) return t.skip(parents > 1 ? "merge commit" : "root commit");
	assert.equal(missingTest(git("diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD").split("\n").filter(Boolean)), undefined);
});

test("the process guard catches a plugin-only commit", () => {
	assert.match(missingTest(["plugins/chat/index.ts", "README.md"]), /plugins\/chat\/index\.ts/);
	assert.equal(missingTest(["plugins/chat/index.ts", "tests/chat/flow-trim-prompt.test.mjs"]), undefined);
	assert.equal(missingTest(["docs/x.md"]), undefined);
});
