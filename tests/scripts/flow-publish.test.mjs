// @area relay/pins @speed pr
// 2026-12-30 (brook: a locked version): with release.follow = live only a published version runs.
// Rules: live moves only forward, together with its tag; a main commit needs a green check and the version in its package.json;
// a fix that main lacks stops the next publish, before any commit is made; after a fix the published files are main's, exactly;
// only a named session may publish. Real git against a bare remote that, as GitHub, refuses a forced push.
import "../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pairCheck } from "../../scripts/pair-check.mjs";
import { gitIn, mayPublish, publish } from "../../scripts/publish.mjs";
import { followedBranch, handedOver, syncMain } from "../../scripts/release.mjs";
import { checkLive } from "../../scripts/wait.mjs";

function world(t) {
	const dir = mkdtempSync(join(tmpdir(), "phi-publish-")), remote = join(dir, "remote.git"), work = join(dir, "work"), mac = join(dir, "mac");
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const run = (cwd, ...a) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
	run(dir, "init", "-q", "--bare", "-b", "main", remote); run(remote, "config", "receive.denyNonFastForwards", "true");
	run(dir, "clone", "-q", remote, work); run(work, "checkout", "-q", "-B", "main");
	const commit = (files, msg = "change") => { for (const [f, s] of Object.entries(files)) writeFileSync(join(work, f), s); run(work, "add", "-A"); run(work, "commit", "-qm", msg); return run(work, "rev-parse", "HEAD"); };
	const version = v => ({ "package.json": JSON.stringify({ version: v }) });
	const w = { work, run, commit, version, red: new Set(), said: [], made: [],
		on: (branch, from) => { run(work, "fetch", "-q", "origin"); run(work, "checkout", "-q", ...(from ? ["-B", branch, from] : [branch])); }, push: b => run(work, "push", "-q", "origin", `HEAD:refs/heads/${b}`),
		live: () => run(remote, "rev-parse", "refs/heads/live"), tag: v => run(remote, "rev-parse", `refs/tags/v${v}`), tree: ref => run(remote, "rev-parse", `${ref}^{tree}`) };
	commit({ "a.txt": "one\ntwo\nthree\n", ...version("0.0.1") }); w.push("main");
	run(dir, "clone", "-q", remote, mac);
	const gh = (...a) => {
		if (a[0] !== "api") { w.made.push(a[2]); return ""; }
		if (a[1] === "user") return { id: 7, login: "someone" };
		if (a[1].endsWith("/pulls")) return [];
		return { check_runs: [{ conclusion: w.red.has(/commits\/(\w+)/.exec(a[1])[1]) ? "failure" : "success" }] };
	};
	w.publish = (v, commit, o = {}) => publish({ git: gitIn(mac), gh, repo: "o/r", version: v, commit, publishers: ["tools"], who: "tools", say: m => w.said.push(m), ...o });
	return w;
}

test("a green main commit goes live with its tag; a merge alone changes nothing", t => {
	const w = world(t), first = w.publish("0.0.1");
	assert.equal(w.live(), first); assert.equal(w.tag("0.0.1"), first); assert.deepEqual(w.made, ["v0.0.1"]);
	w.commit({ "a.txt": "new\n" }); w.push("main");
	assert.equal(w.live(), first);
	const next = w.commit(w.version("0.0.2")); w.push("main");
	assert.equal(w.publish("0.0.2", undefined, { dryRun: true }), next); assert.equal(w.live(), first, "a dry run pushes nothing");
	assert.equal(w.publish("0.0.2"), next); assert.equal(w.live(), next, "no commit of its own is made when live can just move on");
});

test("refused, with nothing pushed: red, wrong version, used version, not on main, already live, not allowed", t => {
	const w = world(t), first = w.publish("0.0.1"), no = (why, ...a) => { assert.throws(() => w.publish(...a), why); assert.equal(w.live(), first); };
	no(/exists already/, "0.0.1");
	const next = w.commit(w.version("0.0.2")); w.push("main");
	no(/does not say 0\.0\.3/, "0.0.3");
	no(/may not publish/, "0.0.2", undefined, { who: "other" });
	w.red.add(next); no(/has not passed/, "0.0.2"); w.red.clear();
	w.on("side", next); const side = w.commit({ "b.txt": "x\n" }); w.push("side");
	no(/not on main/, "0.0.2", side);
	w.publish("0.0.2", next);
	assert.throws(() => w.publish("0.0.1", first), /exists already/);
	assert.equal(w.live(), next);
});

test("an urgent fix leaves out the rest of main; a fix made on an older version is refused", t => {
	const w = world(t), first = w.publish("0.0.1");
	w.commit({ "b.txt": "not ready\n", ...w.version("0.0.3") }); w.push("main");
	w.on("fix", first); const fix = w.commit({ "a.txt": "one\nfixed\nthree\n", ...w.version("0.0.2") }, "fix two"); w.push("fix");
	assert.throws(() => w.publish("0.0.2", fix), /needs --fix/);
	assert.throws(() => w.publish("0.0.2", undefined, { fix: true }), /needs the commit/);
	assert.equal(w.publish("0.0.2", fix, { fix: true }), fix); assert.equal(w.live(), fix);
	w.on("late", first); const late = w.commit(w.version("0.0.4")); w.push("late");
	assert.throws(() => w.publish("0.0.4", late, { fix: true }), /on top of the branch live/, "made before the last fix: it would undo it");
	assert.throws(() => w.run(w.work, "show", `${fix}:b.txt`));
});

test("a fix that main lacks stops the publish; brought over in another form its text names it; then live has main's files exactly", t => {
	const w = world(t), first = w.publish("0.0.1");
	w.commit({ "b.txt": "later\n", ...w.version("0.0.3") }); w.push("main");
	w.on("fix", first); const fix = w.commit({ "a.txt": "one\nfixed\nthree\n", ...w.version("0.0.2") }, "fix two"); w.push("fix"); w.publish("0.0.2", fix, { fix: true });
	assert.throws(() => w.publish("0.0.3"), new RegExp(`main lacks a fix that is in live.*${fix.slice(0, 12)}`)); assert.equal(w.live(), fix);
	w.on("main"); const main = w.commit({ "a.txt": "one\nfixed another way\nthree\n" }, `fix two (#9)\n\n(cherry picked from commit ${fix})`); w.push("main");
	const to = w.publish("0.0.3");
	assert.equal(w.tree("refs/heads/live"), w.tree("refs/heads/main"));
	assert.equal(w.live(), to);
	assert.equal(gitIn(join(w.work, "../mac"))("log", "-1", "--format=%P %ae", to), `${fix} ${main} 7+someone@users.noreply.github.com`);
	// The next versions: the old fix is not asked for again, a new one is.
	w.commit(w.version("0.0.4")); w.push("main"); assert.equal(w.tree(w.publish("0.0.4")), w.tree("refs/heads/main"));
	w.on("fix2", "origin/live");
	const fix2 = w.commit({ "c.txt": "c\n", ...w.version("0.0.5") }, "fix c"); w.push("fix2"); w.publish("0.0.5", fix2, { fix: true });
	w.on("main"); w.commit(w.version("0.0.6")); w.push("main");
	assert.throws(() => w.publish("0.0.6"), new RegExp(`main lacks a fix that is in live.*${fix2.slice(0, 12)}`));
});

test("the same change on main is known without a word", t => {
	const w = world(t), first = w.publish("0.0.1");
	w.commit({ "b.txt": "later\n" }); w.push("main");
	w.on("fix", first); const bump = w.commit(w.version("0.0.2"), "0.0.2"), fix = w.commit({ "a.txt": "one\nfixed\nthree\n" }, "fix two"); w.push("fix"); w.publish("0.0.2", fix, { fix: true });
	w.on("main"); w.run(w.work, "cherry-pick", bump, fix); w.commit(w.version("0.0.3")); w.push("main");
	assert.equal(w.tree(w.publish("0.0.3")), w.tree("refs/heads/main"));
});

// 2027-01-02 (phi and its add-on fully apart): each releases alone, so the two exact versions are tested together first.
// tools: bad and broken stop a normal publish; an urgent fix never waits; every refusal says how to go past it.
test("the pair check runs on the commit before the push: bad and broken stop it, good and off do not", t => {
	const w = world(t), first = w.publish("0.0.1"), seen = [], pair = (result, why = "") => sha => { seen.push([sha, w.live()]); return { result, why }; };
	const next = w.commit(w.version("0.0.2")); w.push("main");
	const no = (answer, why) => { assert.throws(() => w.publish("0.0.2", undefined, { pair: answer }), e => why.test(e.message) && /release\.pairCheck/.test(e.message)); assert.equal(w.live(), first); assert.throws(() => w.tag("0.0.2")); };
	no(pair("bad", "tests/board.test.mjs"), /does not work with the live add-on.*tests\/board\.test\.mjs/); no(pair("broken", "exit 1"), /check is broken, not the commit.*exit 1/);
	w.publish("0.0.2", undefined, { pair: pair("good") }); assert.deepEqual(seen.at(-1), [next, first]); assert.equal(w.live(), next);
	const last = w.commit(w.version("0.0.3")); w.push("main"); w.publish("0.0.3", undefined, { pair: pair("off") }); assert.equal(w.live(), last);
});

// 2027-01-02 (tools): other heavy tests keep the Mac for a while. That is no fault of the commit or the check: wait, and tell the owner once.
test("a busy pair check is tried again until it answers; the owner is told once after 30 minutes, and again when it is over", t => {
	const w = world(t), first = w.publish("0.0.1"), rows = []; let now = 0, asked = 0, live = first;
	const next = w.commit(w.version("0.0.2")); w.push("main");
	const o = { now: () => now, wait: ms => { assert.equal(w.live(), live, "nothing goes out while it waits"); now += ms; }, tell: row => rows.push(row && [row.result, row.sha, now / 60_000]) };
	w.publish("0.0.2", undefined, { ...o, pair: () => ({ result: ++asked < 7 ? "busy" : "good", why: "x" }) });
	assert.equal(w.live(), next); assert.equal(asked, 7); assert.deepEqual(rows, [["busy", next.slice(0, 12), 30], ""], "every 10 minutes");
	rows.length = asked = 0; live = next; w.commit(w.version("0.0.3")); w.push("main");
	w.publish("0.0.3", undefined, { ...o, pair: () => ({ result: ++asked < 3 ? "busy" : "good", why: "x" }) }); assert.deepEqual(rows, [""], "a short wait is not told");
});

test("a broken pair check is told to the owner; bad is not, the one who publishes sees it", t => {
	const w = world(t), rows = []; w.publish("0.0.1"); const next = w.commit(w.version("0.0.2")); w.push("main");
	for (const result of ["broken", "bad"]) assert.throws(() => w.publish("0.0.2", undefined, { pair: () => ({ result, why: "tests/x.test.mjs" }), tell: row => rows.push(row) }));
	assert.deepEqual(rows, [{ result: "broken", sha: next.slice(0, 12), why: "tests/x.test.mjs" }, ""]);
});

test("an urgent fix is pushed first and checked after, whatever the check says", t => {
	const w = world(t); let from = w.publish("0.0.1");
	for (const [v, result] of [["0.0.2", "bad"], ["0.0.3", "broken"], ["0.0.4", "busy"]]) {
		w.on("fix", from); const fix = from = w.commit(w.version(v)), seen = []; w.push("fix");
		w.publish(v, fix, { fix: true, pair: sha => { seen.push([sha, w.live()]); return { result, why: "x" }; } });
		assert.deepEqual(seen, [[fix, fix]]); assert.match(w.said.join("\n"), /skipped for this fix/);
	}
});

test("the pair check's answer: 0 good, 3 twice bad, 4 busy, anything else a broken check, its own off is not good; the folder is gone after", t => {
	const w = world(t), said = [], folders = [];
	const run = (code, o = {}) => pairCheck("HEAD", { command: [process.execPath, "-e", `const fs = require("fs"), d = process.argv.at(-1); if (!fs.existsSync(d + "/made")) process.exit(9); ${code}`], repoDir: w.work, say: m => said.push(m),
		make: (sha, { dir }) => { folders.push(dir); mkdirSync(dir); writeFileSync(join(dir, "made"), ""); }, ...o });
	const is = (r, result, why = /^$/) => { assert.equal(r.result, result); assert.match(r.why, why); };
	is(run("console.log('good: a with b')"), "good"); is(run("console.log('off: nothing was checked')"), "off"); assert.match(said.at(-1), /OFF, this commit was not tested/); is(run("", { command: [] }), "off");
	is(run("console.log('bad: a with b\\n  tests/x.test.mjs'); process.exitCode = 3"), "bad", /^bad: a with b; tests\/x\.test\.mjs$/);
	const once = code => `if (fs.existsSync(d + "/again")) ${code}; fs.writeFileSync(d + "/again", ""); process.exit(3)`;
	is(run(once("process.exit(0)")), "good"); is(run(once("process.exit(1)")), "broken", /exit 1/);
	is(run("console.log('busy: other tests run'); process.exitCode = 4"), "busy", /^busy: other tests run$/); assert.match(said.at(-1), /busy, this commit was not tested/); is(run(once("process.exit(4)")), "busy");
	is(run("console.log('broken: a with b\\n  tests/moved.test.mjs'); process.exitCode = 2"), "broken", /tests\/moved\.test\.mjs; exit 2$/);
	is(run("process.exit(1)"), "broken", /exit 1/); is(run("process.kill(process.pid, 'SIGKILL')"), "broken", /SIGKILL/);
	is(run("", { command: ["/no/such/command"] }), "broken", /ENOENT/); is(run("", { make: () => { throw Error("no npm"); } }), "broken", /no npm/); assert.match(said.at(-1), /broken, not the commit \(no npm\)/);
	// A hanging check is stopped, and is broken whatever it answers on its way out.
	is(run("process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000)", { limitMs: 600 }), "broken", /stopped after 0\.01 min/);
	assert.match(folders[0], new RegExp(`/${w.run(w.work, "rev-parse", "--short=12", "HEAD")}$`), "named by the commit, for the check's log"); for (const f of folders) assert.ok(!existsSync(f));
});

test("who may publish: a named session, or a person's own terminal", () => {
	assert.equal(mayPublish("tools", ["tools"]), ""); assert.equal(mayPublish(undefined, []), "");
	for (const name of ["other", ""]) assert.match(mayPublish(name, ["tools"]), /may not publish/);
	assert.match(mayPublish("tools", []), /names nobody/);
});

test("the follower asks for the branch it follows; no such branch is a failed fetch, never main", () => {
	const sha = "b".repeat(40), asked = [], io = { hasCommit: () => true, fetch: () => {}, lsRemote: ref => { asked.push(ref); return `${sha}\t${ref}`; } };
	assert.equal(syncMain({ ...io, branch: "live" }).sha, sha); assert.deepEqual(asked, ["refs/heads/live"]);
	const none = syncMain({ ...io, branch: "live", lsRemote: () => "" }); assert.match(none.err, /live/); assert.equal(none.sha, undefined);
	assert.match(syncMain({ ...io, branch: "live", lsRemote: () => `${sha}\trefs/heads/main` }).err, /live/);
});

test("what the Mac follows: main unless the config says live; a config it cannot read is never main; an older release checkout is refused", t => {
	const dir = mkdtempSync(join(tmpdir(), "phi-follow-")), put = s => writeFileSync(join(dir, "config.json"), s);
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	assert.equal(followedBranch(dir), "main"); put("{}"); assert.equal(followedBranch(dir), "main"); put('{"release":{"follow":"live"}}'); assert.equal(followedBranch(dir), "live");
	for (const bad of ["{ oops", '{"release":{"follow":"Live"}}']) { put(bad); assert.throws(() => followedBranch(dir)); }
	assert.equal(handedOver("main", undefined), "", "an older checkout, not locked: as today"); assert.equal(handedOver("live", "live"), "");
	assert.match(handedOver("live", undefined), /release:install/);
});

test("wait.mjs live does not wait for hours for a merge that is not published", () => {
	const at = "c".repeat(40), manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")), pr = { url: "https://github.com/MisterBrookT/phi/pull/1", merge: "d".repeat(40) };
	const look = (relation, locked) => checkLive({ prs: [pr], status: { live: at.slice(0, 12), stability: "stable" }, manifest, list: [], read: () => at, compare: () => relation, locked });
	assert.match(look("behind", true), /only with the next published version/); assert.match(look("diverged", true), /only with the next published version/);
	assert.equal(look("ahead", true), "ok"); assert.equal(look("behind", false), "wait");
});
