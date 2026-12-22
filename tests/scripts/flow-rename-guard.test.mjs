// @area tools @speed commit
// brook 2026-12-06 (handoff "routing + config", item e): "any script that moves a data dir refuses if the target exists,
// and refuses to run from inside the dir it moves (on 12-06 the mv put the old dir INSIDE an existing ~/.phi). Add a rename
// checklist script and test that greps every repo under ~/workspace/tools, configured checkout paths, ~/Library/LaunchAgents and
// mackit's svkit services.toml for leftovers of an old name. mackit was missed on 12-06."
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { moveDir, refuseMove } from "../../scripts/move-dir.mjs";
import { leftovers, places } from "../../scripts/rename-check.mjs";

test("move-dir refuses an existing target and running from inside the source; a clean move works", () => {
	const t = mkdtempSync(join(tmpdir(), "phi-move-")), from = join(t, ".old"), to = join(t, ".phi");
	mkdirSync(join(from, "sub"), { recursive: true }); mkdirSync(to);
	assert.match(refuseMove(from, to, t), /exists/);
	assert.throws(() => moveDir(from, to, t), /refused/);
	assert.equal(existsSync(join(to, ".old")), false, "nothing was moved inside the target");
	const fresh = join(t, ".phi2");
	assert.match(refuseMove(from, fresh, join(from, "sub")), /inside the dir it moves/);
	assert.match(refuseMove(from, join(from, "x"), t), /inside/);
	moveDir(from, fresh, t);
	assert.ok(existsSync(join(fresh, "sub"))); assert.equal(existsSync(from), false);
});

test("rename-check finds the old name in repos, LaunchAgents and mackit's services.toml, as a word only", () => {
	const home = mkdtempSync(join(tmpdir(), "phi-rename-")), tools = join(home, "workspace/tools");
	const repo = join(tools, "mackit"); mkdirSync(join(repo, "svkit"), { recursive: true });
	execFileSync("git", ["init", "-q", repo]);
	writeFileSync(join(repo, "svkit/services.toml"), 'cmd = ["node", "~/workspace/tools/oldnm/scripts/x.mjs"]\nok = "oldnmx"\n');
	writeFileSync(join(repo, "a.ts"), 'const p = "oldnm-anthropic";\nconst q = "oldnmy";\n');
	execFileSync("git", ["-C", repo, "add", "."]);
	const config = join(home, "agent-config");
	execFileSync("git", ["init", "-q", config]);
	writeFileSync(join(config, "config.txt"), "oldnm\n");
	execFileSync("git", ["-C", config, "add", "."]);
	mkdirSync(join(home, "Library/LaunchAgents"), { recursive: true });
	writeFileSync(join(home, "Library/LaunchAgents/dev.brook.oldnm-hub.plist"), "<string>/Users/b/.oldnm/live</string>\n");
	const p = places(home, [config]);
	assert.ok(p.files.some(f => f.endsWith("svkit/services.toml")), "mackit's services.toml is always on the list");
	const hits = leftovers("oldnm", p);
	assert.ok(hits.some(h => /services\.toml:1:/.test(h)), hits.join("\n"));
	assert.ok(hits.some(h => /a\.ts:1:/.test(h)));
	assert.ok(hits.some(h => /config\.txt:1:/.test(h)));
	assert.ok(hits.some(h => /dev\.brook\.oldnm-hub\.plist:1:/.test(h)));
	assert.ok(!hits.some(h => /oldnm[xy]/.test(h)), "oldnmx, oldnmy are not the old name");
});
