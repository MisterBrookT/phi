// @area tools @speed pr
// Release design step 1 (tools 2026-12-26): "The PR builds and checks the package on a macOS runner. Nobody uses it yet."
// Rule: the package is named after the git tree, holds the committed files (never an uncommitted one) and the binaries, still
// executable, and its sha256 is saved beside it. The PR job builds it only for this repo's own branches, without secrets.
import "../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { wrongBuild } from "../../scripts/package-binaries.mjs";
import { pack, unpack } from "../../scripts/release-package.mjs";

test("the package is the committed tree plus the binaries, named after the tree, with its sha256", t => {
	const d = mkdtempSync(join(tmpdir(), "phi-pkg-")), repo = join(d, "repo"), out = join(d, "out"), dir = join(d, "unpacked");
	t.after(() => rmSync(d, { recursive: true, force: true }));
	mkdirSync(join(repo, "node_modules/a"), { recursive: true }); writeFileSync(join(repo, "node_modules/a/index.js"), "dep");
	const git = (...a) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd: repo, encoding: "utf8" }).trim();
	writeFileSync(join(repo, ".gitignore"), "node_modules\n"); writeFileSync(join(repo, "a.txt"), "committed");
	git("init", "-q"); git("add", "."); git("commit", "-qm", "one");
	writeFileSync(join(repo, "a.txt"), "edited"); writeFileSync(join(repo, "new.txt"), "uncommitted");
	const bin = join(d, "phi-hub-0123456789abcdef"); writeFileSync(bin, "binary", { mode: 0o755 });

	const p = pack({ repoDir: repo, out, binaries: [bin] });
	assert.equal(p.file, join(out, `phi-${git("rev-parse", "HEAD^{tree}")}.tar.gz`));
	const sum = createHash("sha256").update(readFileSync(p.file)).digest("hex");
	assert.equal(p.sha256, sum);
	assert.equal(readFileSync(`${p.file}.sha256`, "utf8"), `${sum}  phi-${p.tree}.tar.gz\n`);

	unpack({ file: p.file, dir, modules: join(repo, "node_modules") });
	assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "committed");
	assert.ok(!existsSync(join(dir, "new.txt")));
	assert.ok(statSync(join(dir, "bin/phi-hub-0123456789abcdef")).mode & 0o100, "the binary can run");
	assert.equal(readFileSync(join(dir, "node_modules/a/index.js"), "utf8"), "dep");
	// Another commit with the same files is the same tree: the merge finds the PR's package.
	git("checkout", "-q", "--", "a.txt"); git("commit", "-q", "--allow-empty", "-m", "two");
	assert.equal(pack({ repoDir: repo, out, binaries: [] }).tree, p.tree);
});

test("the PR job: macOS, only this repo's own branches, read only, no secrets, kept 3 days", () => {
	const job = parse(readFileSync(new URL("../../.github/workflows/pr.yml", import.meta.url), "utf8")).jobs["release-package"], text = JSON.stringify(job);
	assert.equal(job["runs-on"], "macos-latest");
	assert.match(job.if, /head\.repo\.full_name == github\.repository/);
	assert.deepEqual(job.permissions, { contents: "read" });
	assert.doesNotMatch(text, /secrets\./);
	assert.equal(job.steps[0].with["persist-credentials"], false);
	assert.ok(job.steps.some(s => /release-package\.mjs/.test(s.run ?? "")));
	assert.equal(job.steps.at(-1).with["retention-days"], 3);
});

// tools 2026-12-26: "Also check they are built for this Mac's architecture and macOS version."
test("a binary for another chip, a newer macOS, or with a library outside the system is refused", () => {
	const mac = { arch: "arm64", macos: "26.5" }, ok = { archs: "arm64\n", load: "    minos 11.0\n      sdk 26.5\n         name /usr/lib/libSystem.B.dylib (offset 24)\n" };
	assert.equal(wrongBuild(ok, mac), "");
	assert.equal(wrongBuild({ ...ok, archs: "x86_64 arm64\n", load: "minos 26.5" }, mac), "");
	assert.match(wrongBuild({ ...ok, archs: "x86_64\n" }, mac), /built for x86_64, not arm64/);
	for (const v of ["26.6", "27.0"]) assert.match(wrongBuild({ ...ok, load: `minos ${v}` }, mac), new RegExp(`needs macOS ${v}`));
	assert.match(wrongBuild({ ...ok, load: "" }, mac), /names no macOS version/);
	assert.match(wrongBuild({ ...ok, load: `${ok.load}         name /opt/homebrew/lib/libfoo.dylib (offset 24)\n` }, mac), /needs \/opt\/homebrew\/lib\/libfoo\.dylib/);
});
