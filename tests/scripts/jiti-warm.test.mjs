// @area tools @speed pr
// brook 2026-12-21 (reload-cache, via tools): a session reloading onto a new release recompiled every extension (jiti's
// cache key holds the file's full path; each release is a new folder): 234 of 584 modules per release, a reload of 84 s
// at load 30. Rule: release.mjs warms the candidate before the flip, so a load of that release then compiles nothing; the
// cache drops files unused for a day.
import test from "node:test";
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
