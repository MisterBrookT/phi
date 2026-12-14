// @area relay/pins @speed commit
// brook 2026-12-09 (Goal 2, "commit -> deployed (Mac live + phone relay) in under 3 min on a clean run"): "Release: cut the
// 0-2 min poll. release.mjs --follow polls `git ls-remote origin main` every 15 s (cheap) and only fetches/builds when the
// sha changes; keep launchd as the supervisor. Test it."
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { syncMain } from "../../scripts/release.mjs";

test("--follow fetches only when origin's main moved; an unchanged sha costs one ls-remote", () => {
	const calls = [];
	const io = (remote, local) => ({ lsRemote: () => { calls.push("ls"); return remote; }, localSha: () => local, fetch: () => calls.push("fetch") });
	assert.deepEqual(syncMain(io("aaa", "aaa")), { fetched: false, err: "" });
	assert.deepEqual(calls, ["ls"]);
	calls.length = 0;
	assert.deepEqual(syncMain(io("bbb", "aaa")), { fetched: true, err: "" });
	assert.deepEqual(calls, ["ls", "fetch"]);
});

test("a failing ls-remote or fetch is a fetch failure (counted toward the 4u alert)", () => {
	const boom = () => { throw Object.assign(Error("x"), { stderr: "fatal: unable to access\n" }); };
	assert.equal(syncMain({ lsRemote: boom, localSha: () => "a", fetch: () => {} }).err, "fatal: unable to access");
	assert.equal(syncMain({ lsRemote: () => "b", localSha: () => "a", fetch: boom }).err, "fatal: unable to access");
});

test("launchd runs --follow every 15 s (it never starts a second one while a build runs)", () => {
	const plist = readFileSync(new URL("../../scripts/dev.brook.phi-release.plist", import.meta.url), "utf8");
	assert.match(plist, /<key>StartInterval<\/key>\s*<integer>15<\/integer>/);
});
