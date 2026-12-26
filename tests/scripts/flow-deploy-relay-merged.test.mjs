// @area relay/pins @speed pr
// Only merged code goes on the phone page. 4u 11-10: a worker's commit on a worktree branch went live (844b33b7). tools 2026-12-26: the
// branch name is not enough (a local main can hold unpushed work), and there is no bypass.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../helpers/temp-dir.mjs";

const root = join(import.meta.dirname, "../..");

test("the relay deploy runs from a release or from a clean checkout of merged code, and refuses everything else", () => {
	const dir = tempDir("phi-deploy-"), home = tempDir("phi-deploy-home-");
	for (const f of ["scripts", "plugins", "package.json"]) cpSync(join(root, f), join(dir, f), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	writeFileSync(join(dir, ".gitignore"), "node_modules\n.wrangler\n");
	const git = (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", ...a], { encoding: "utf8" });
	const commit = text => { writeFileSync(join(dir, "page.txt"), text); git("add", "-A"); git("commit", "-qm", text); };
	// The home has no relay configured, so a deploy that is let through stops at "could not read the live slot".
	const deploy = () => { const r = spawnSync(process.execPath, [join(dir, "scripts/deploy-relay.mjs")], { cwd: dir, encoding: "utf8", env: { ...process.env, HOME: home, PHI_HOME: home } }); assert.equal(r.status, 1); return r.stdout + r.stderr; };
	const refused = why => { const out = deploy(); assert.match(out, /refused, nothing changed/); assert.match(out, why); };
	const letThrough = () => { const out = deploy(); assert.doesNotMatch(out, /refused/); assert.match(out, /could not read the live slot/); };

	refused(/neither a release nor a git checkout/);
	git("init", "-q", "-b", "main"); commit("merged");
	refused(/not in origin\/main/); // no origin/main at all
	git("update-ref", "refs/remotes/origin/main", "HEAD");
	letThrough();
	writeFileSync(join(dir, "stray.ts"), ""); refused(/uncommitted files:\n\?\? stray\.ts/); rmSync(join(dir, "stray.ts"));
	writeFileSync(join(dir, "page.txt"), "edited"); refused(/uncommitted files:\n M page\.txt/); git("checkout", "-q", "page.txt");
	commit("unpushed on main"); refused(/not in origin\/main/);
	git("checkout", "-q", "-b", "work", "origin/main"); letThrough(); // a branch name alone says nothing either way
	commit("on a branch"); refused(/not in origin\/main/);
	rmSync(join(dir, ".git"), { recursive: true }); writeFileSync(join(dir, "RELEASE"), "abc\n");
	letThrough();
});
