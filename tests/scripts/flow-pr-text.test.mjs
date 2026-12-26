// @area tools @speed commit
// tools 2026-12-26: a PR's title and text become permanent public history on main, so they hold no private name and are not
// empty. A merge by hand uses exactly the text that was checked, on exactly the commit that was tested.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { textFaults } from "../../scripts/pr-text.mjs";

const root = new URL("../../", import.meta.url).pathname, sha = "a".repeat(40), name = ["tang", "yinghao"].join("");

test("an empty text and a private name are faults, and the message does not repeat the name", () => {
	assert.deepEqual(textFaults({ title: "Fix", body: "What and why." }), []);
	for (const body of [null, "", "  \n", "<!-- template -->"]) assert.match(textFaults({ title: "Fix", body }).join(), /empty/);
	for (const pr of [{ title: `Fix ${name}`, body: "x" }, { title: "Fix", body: `ok\nsee /Users/${name}/x` }]) { const f = textFaults(pr).join(); assert.match(f, /private name/); assert.ok(!f.includes(name)); }
});

/** Runs the script with a stand-in for gh that serves one PR and records a merge. */
function run(pr, ...args) {
	const dir = mkdtempSync(join(tmpdir(), "phi-pr-text-")), merged = join(dir, "merged");
	writeFileSync(join(dir, "pr.json"), JSON.stringify(pr));
	writeFileSync(join(dir, "gh"), `#!/bin/sh\nif [ "$1" = api ]; then cat "${dir}/pr.json"; else printf '%s\\n' "$@" > "${merged}"; echo --- >> "${merged}"; cat >> "${merged}"; fi\n`); chmodSync(join(dir, "gh"), 0o755);
	const r = spawnSync(process.execPath, [join(root, "scripts/pr-text.mjs"), ...args], { encoding: "utf8", env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r" } });
	return { code: r.status, merged: existsSync(merged) ? readFileSync(merged, "utf8") : "" };
}

test("--merge merges the tested commit with the checked text, and merges nothing on a fault", () => {
	const ok = run({ title: "Fix it", body: "Because `x`.\n$(no shell)" }, "7", "--merge", sha);
	assert.equal(ok.code, 0);
	assert.equal(ok.merged, `pr\nmerge\n7\n-R\no/r\n--squash\n--match-head-commit\n${sha}\n--subject\nFix it (#7)\n--body-file\n-\n---\nBecause \`x\`.\n$(no shell)`);
	assert.deepEqual(run({ title: "Fix it", body: "" }, "7", "--merge", sha), { code: 1, merged: "" });
	assert.deepEqual(run({ title: "Fix it", body: "x" }, "7", "--merge", "abc123"), { code: 2, merged: "" }, "a full sha only");
	assert.deepEqual(run({ title: "Fix it", body: "x" }, "7"), { code: 0, merged: "" }, "the check alone merges nothing");
});

test("the required job checks every PR's text", () => {
	const job = execFileSync("sed", ["-n", "/^  test:/,$p", join(root, ".github/workflows/pr.yml")], { encoding: "utf8" });
	assert.match(job, /name: test \(locked\)[\s\S]*node scripts\/pr-text\.mjs \$\{\{ github\.event\.pull_request\.number \}\}/);
});
