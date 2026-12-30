// @area tools @speed commit
// @passes-on-base brook 12-09: allow .gitleaks.toml at the root; same rule checked
// @passes-on-base widened the allow-list for lint configs (eslint.config.mjs, eslint.typed.config.mjs, eslint-suppressions.json, knip.json, .dependency-cruiser.cjs, tsconfig.json); the base has none of them
// @passes-on-base allows services.yaml, the list mackit runs from ~/.phi/live (mackit 2026-12-30); the base has no such file
// brook 11-10 (phi arch step 2): "make this whole thing easy to manage. Simple is greatest."
// The repo root tracks only project files; scratch scripts, profiles, session dumps and proposals stay out.
import test from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url).pathname;
const isProjectFile = f => /^(\.gitignore|\.gitleaks\.toml|LICENSE|README\.md|CHANGELOG\.md|ROADMAP\.md|THIRD_PARTY_NOTICES\.md|package(-lock)?\.json|eslint(\.typed)?\.config\.mjs|eslint-suppressions\.json|knip\.json|services\.yaml|tsconfig\.json|\.dependency-cruiser\.cjs|[A-Z]+S\.md)$/.test(f);

test("repo root tracks only project files", () => {
	const files = execSync("git ls-files", { cwd: root, encoding: "utf8" }).trim().split("\n");
	assert.deepEqual(files.filter(f => !f.includes("/") && !isProjectFile(f)), []);
});

// tools 2026-12-26: a test's undefined/remote/access.log was in the public repo for 11 days.
test("no log file and no folder named undefined is tracked", () => {
	const files = execSync("git ls-files", { cwd: root, encoding: "utf8" }).trim().split("\n");
	assert.deepEqual(files.filter(f => /\.log$|(^|\/)undefined\//.test(f)), []);
});

// tools 2026-12-26: every PR added a line at the top of CHANGELOG.md, so each merge put nearly all open PRs in conflict (GitHub
// ignores merge=union). The file is closed; what a PR changes goes in its text, which becomes the commit message.
test("CHANGELOG.md is closed: a PR describes its change in the PR text", () => {
	const sha = createHash("sha256").update(readFileSync(`${root}CHANGELOG.md`)).digest("hex");
	assert.equal(sha, "54ea8af71f19c70ba86911fd42334a64ea77087d5c6622ee5dd471d196d8c1be", "undo your change to CHANGELOG.md and put it in the PR text");
});

test("scratch is gitignored", () => {
	for (const f of [".manus/x", "pv.mjs", "prof-1.cpuprofile", "pi-session-1.html", ".shots/a.png", "services.toml"]) {
		const out = execSync(`git check-ignore --no-index -q ${f} && echo yes || echo no`, { cwd: root, encoding: "utf8" }).trim();
		assert.equal(out, "yes", f);
	}
});
