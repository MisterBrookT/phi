// @area tools @speed commit
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base path update for the packages/subagents -> plugins/subagents/backend move
// brook 2026-11-26: "each dir like mackit/ should have a README so I know what it does, how it is constructed
// (architecture, data flow); keep minimal and clean, high level is enough. ... each component with a README."
// Rule: every component folder has a short README.md; OWNS.md is merged into it and gone.
import test from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";

const root = new URL("../", import.meta.url).pathname;
const dirs = p => readdirSync(root + p).filter(d => statSync(root + p + "/" + d).isDirectory()).map(d => `${p}/${d}`);
const components = () => [
	"apps", "docs", "ios-ui-tests", "plugins", "scripts", "state", "tests",
	...dirs("apps"), ...dirs("plugins"), ...dirs("plugins/remote"), ...dirs("plugins/remote/transports"),
];

test("every component folder has a README.md", () => {
	assert.deepEqual(components().filter(d => !existsSync(`${root}${d}/README.md`)), []);
});

test("our READMEs stay short (under ~40 lines)", () => {
	const ours = components();
	assert.deepEqual(ours.filter(d => readFileSync(`${root}${d}/README.md`, "utf8").split("\n").length > 45), []);
});

test("no OWNS.md left: ownership lives in each README", () => {
	assert.equal(execSync("git ls-files '*OWNS.md'", { cwd: root, encoding: "utf8" }).trim(), "");
});
