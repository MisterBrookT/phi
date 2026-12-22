// @area relay/pins @speed commit
// brook 2026-12-09 (Goal 2, "commit -> deployed (Mac live + phone relay) in under 3 min on a clean run"): "Release: cut the
// 0-2 min poll. release.mjs --follow polls `git ls-remote origin main` every 15 s (cheap) and only fetches/builds when the
// sha changes; keep launchd as the supervisor. Test it."
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { syncMain, fetchMainObject } from "../../scripts/release.mjs";

const sha = "b".repeat(40);
test("--follow fetches only if the advertised commit is missing", () => {
	const calls = [];
	const io = available => ({ lsRemote: () => `${sha}\trefs/heads/main`, hasCommit: () => available, fetch: head => calls.push(head) });
	assert.deepEqual(syncMain(io(true)), { sha, fetched: false, err: "" });
	assert.deepEqual(calls, []);
	assert.deepEqual(syncMain(io(false)), { fetched: true, err: "Advertised main commit is unavailable after fetch" });
	assert.deepEqual(calls, [sha]);
});

test("object-only fetch ignores a held tracking ref lock and leaves FETCH_HEAD intact", t => {
	const dir = mkdtempSync(join(tmpdir(), "phi-release-object-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const source = join(dir, "source"), checkout = join(dir, "checkout");
	const run = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
	const commit = () => run(source, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-qm", "fixture");
	run(dir, "init", "-q", "-b", "main", source); commit();
	const old = run(source, "rev-parse", "HEAD");
	run(dir, "clone", "-q", `file://${source}`, checkout); commit();
	const pin = run(source, "rev-parse", "HEAD");
	commit();
	const head = run(source, "rev-parse", "HEAD");
	run(checkout, "update-ref", "refs/remotes/origin/main", old);
	writeFileSync(join(checkout, ".git/FETCH_HEAD"), "developer fetch marker\n");
	writeFileSync(join(checkout, ".git/refs/remotes/origin/main.lock"), "");
	for (const id of [pin, head]) assert.throws(() => run(checkout, "cat-file", "-t", id));
	fetchMainObject(args => run(checkout, ...args), head);
	assert.equal(run(checkout, "rev-parse", "origin/main"), old);
	assert.equal(readFileSync(join(checkout, ".git/FETCH_HEAD"), "utf8"), "developer fetch marker\n");
	for (const id of [old, pin, head]) assert.equal(run(checkout, "cat-file", "-t", id), "commit");
	assert.throws(() => run(checkout, "fetch", "-q", "origin", "main"), /cannot lock ref/);
});

test("a failing ls-remote or fetch is a fetch failure (counted toward the 4u alert)", () => {
	const boom = () => { throw Object.assign(Error("x"), { stderr: "fatal: unable to access\n" }); };
	assert.equal(syncMain({ lsRemote: boom, hasCommit: () => false, fetch: () => {} }).err, "fatal: unable to access");
	assert.equal(syncMain({ lsRemote: () => `${sha}\trefs/heads/main`, hasCommit: () => false, fetch: boom }).err, "fatal: unable to access");
});

test("launchd runs --follow every 15 s (it never starts a second one while a build runs)", () => {
	const plist = readFileSync(new URL("../../scripts/dev.brook.phi-release.plist", import.meta.url), "utf8");
	assert.match(plist, /<key>StartInterval<\/key>\s*<integer>15<\/integer>/);
});
