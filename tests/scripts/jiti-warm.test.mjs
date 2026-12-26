// @area tools @speed pr
// brook 2026-12-21 (reload-cache, via tools): a session reloading onto a new release recompiled every extension (jiti's
// cache key holds the file's full path; each release is a new folder): 234 of 584 modules per release, a reload of 84 s
// at load 30. Rule: release.mjs warms the candidate before the flip, so a load of that release then compiles nothing; the
// cache drops files unused for a day.
import test from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionFiles, prune, warm } from "../../scripts/jiti-warm.mjs";

const repo = new URL("../..", import.meta.url).pathname;

/** A fixture release: two extensions (one in a package), each importing a helper, and the repo's node_modules. */
function release(home, id) {
	const dir = join(home, id); mkdirSync(join(dir, "pkg"), { recursive: true });
	writeFileSync(join(dir, "a.ts"), 'import { n } from "./help.ts";\nexport default function (pi: unknown) { return n as number; }\n');
	writeFileSync(join(dir, "help.ts"), "export const n: number = 1;\n");
	writeFileSync(join(dir, "pkg/b.ts"), "export default function (pi: unknown): void {}\n");
	writeFileSync(join(dir, "package.json"), JSON.stringify({ name: id, pi: { extensions: ["./a.ts"] } }));
	writeFileSync(join(dir, "pkg/package.json"), JSON.stringify({ name: `${id}-pkg`, pi: { extensions: ["./b.ts"] } }));
	symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
	return dir;
}

test("warm compiles a new release once; the next load of it is all cache hits", async t => {
	const home = mkdtempSync(join(tmpdir(), "jiti-warm-")), cache = join(home, "cache");
	const saved = process.env.TMPDIR; process.env.TMPDIR = cache; mkdirSync(cache);
	t.after(() => { process.env.TMPDIR = saved; rmSync(home, { recursive: true, force: true }); });
	const rel = release(home, "r1");
	assert.deepEqual(extensionFiles(rel).map(f => f.slice(f.lastIndexOf("r1/") + 3)).sort(), ["a.ts", "pkg/b.ts"]);
	const first = await warm(rel);
	assert.equal(first.files, 2);
	assert.ok(first.miss >= 3 && first.hit === 0, `cold: ${JSON.stringify(first)}`);
	const again = await warm(rel);
	assert.equal(again.miss, 0, "a warmed release compiles nothing");
	assert.ok(again.used.length >= 3, "it names the cache files it read");
});

test("prune drops cache files unused for a day, keeps the rest", () => {
	const dir = mkdtempSync(join(tmpdir(), "jiti-prune-"));
	try {
		for (const f of ["old.mjs", "new.mjs"]) writeFileSync(join(dir, f), "");
		const day = 86_400_000, now = Date.now(), old = new Date(now - 2 * day);
		utimesSync(join(dir, "old.mjs"), old, old);
		assert.equal(prune(dir, { now }), 1);
		assert.deepEqual(readdirSync(dir), ["new.mjs"]);
	} finally { rmSync(dir, { recursive: true, force: true }); }
	assert.match(readFileSync(join(repo, "scripts/release.mjs"), "utf8"), /scripts\/jiti-warm\.mjs"\), dir\]/, "release.mjs warms the candidate");
});

// tools 2026-12-26: pi-x releases on its own, so a day without one left its compiled files "unused" and a phi release deleted them.
test("a phi release keeps the compiled files of pi-x's releases, also of modules loaded later, and drops those of a gone one", async t => {
	const home = mkdtempSync(join(tmpdir(), "jiti-addon-")), cache = join(home, "cache"), addon = join(home, ".addon/releases"), agent = join(home, "agent");
	const saved = process.env.TMPDIR; process.env.TMPDIR = cache; mkdirSync(cache); mkdirSync(addon, { recursive: true }); mkdirSync(agent);
	t.after(() => { process.env.TMPDIR = saved; rmSync(home, { recursive: true, force: true }); });
	const live = release(addon, "x2"), gone = release(addon, "x1"), manifest = join(live, "package.json"), plain = readFileSync(manifest, "utf8");
	symlinkSync(live, join(home, ".addon/live"));
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ packages: ["npm:other", { source: "../.addon/live" }] }));
	// later.ts is compiled, but no extension imports it at load: warming the release again would not name it.
	writeFileSync(join(live, "later.ts"), "export default function (pi: unknown): void {}\n");
	writeFileSync(manifest, JSON.stringify({ name: "x2", pi: { extensions: ["./a.ts", "./later.ts"] } }));
	const kept = (await warm(live)).used, dead = (await warm(gone)).used;
	writeFileSync(manifest, plain); rmSync(gone, { recursive: true });
	assert.ok(kept.some(f => f.includes("later")) && dead.length >= 3);
	const old = new Date(Date.now() - 2 * 86_400_000);
	for (const f of [...kept, ...dead]) utimesSync(f, old, old);
	const env = { ...process.env, HOME: home, PI_CODING_AGENT_DIR: agent, TMPDIR: cache }; delete env.PHI_PACKAGES; // the runner sets it to ""
	const run = spawnSync(process.execPath, [join(repo, "scripts/jiti-warm.mjs"), release(home, "phi1")], { encoding: "utf8", env });
	assert.equal(run.status, 0, run.stderr);
	const left = new Set(readdirSync(cache, { recursive: true }).map(f => f.split("/").pop())), names = l => l.map(f => f.split("/").pop());
	assert.deepEqual(names(kept).filter(f => !left.has(f)), [], "the live pi-x release lost compiled files");
	assert.deepEqual(names(dead).filter(f => left.has(f)), [], "a gone release's files stay");
	assert.equal((await warm(live)).miss, 0, "nothing is compiled again");
});
