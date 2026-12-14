// @area health @speed commit
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-09: "make our whole mechanism more simple", "these all should be in one place".
// Every setting a person would change lives in ~/.phi/config.json knobs (plugins/core/config-schema.ts) and nowhere else: no env var,
// no per-feature JSON. This test reads the source, so a new hidden tunable fails here instead of drifting.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const root = new URL("../..", import.meta.url).pathname;
const src = f => readFileSync(root + f, "utf8");
const all = execSync("git ls-files 'plugins/**/*.ts' 'packages/**/*.ts'", { cwd: root, encoding: "utf8" }).trim().split("\n").filter(f => !/\.test\.|\/vendor\//.test(f) && existsSync(root + f)); // a file deleted but not yet committed is gone

// Removed or moved settings: none of these may be read anywhere again.
const GONE = [
	[/PHI_QUESTION_TIMEOUT_MIN|PHI_AUTOCLOSE_HOURS|PHI_FAST_BUDGET|PHI_TOOL_QUIET_(FLAG|STOP)_MS|PHI_BEHAVIOR_FILE|PHI_REMOTE_AUTORELOAD/, "tunable env var (use knobs.json)"],
	[/["']wait\.(noReplyMin|giveUpMin|checksMin)["']|\bWAIT_MS\b|CHECK_GIVE_UP_MS|\bSTEP_MIN\b/, "removed wait knob"],
	[/["']foryou\.(fastSec|pileMin|sweepMin|tidyDays)["']|["']review\.(on|time)["']/, "old For you knob name"],
	[/knob\(["'](4u\.tidyDays|agents\.perTask|agents\.perSession|question\.autoPickMin|tool\.stopSilentMin)["']\)/, "cut knob (brook 11-09: simplify; fixed in code)"],
	// brook 11-20 (3f99c787, 4u one round): the round interval is the 4u daemon config's intervalSec again; 4u.sweepMin is gone.
	[/\.fastSec\b/, "old 4u fast-lane interval"],
	[/behavior\.json|["'~/.]\.?phi\/health\.json|readSchedule\([^)]*\)\.at\b/, "settings in another file"],
	[/Math\.min\(requested(Concurrency|Spawns)/, "hidden subagent clamp"],
	[/PI_SUBAGENT_MAX_SPAWNS_PER_(RUN|SESSION) \?\?=/, "hard-coded subagent limit"],
];
test("brook 11-09 'these all should be in one place': no tunable outside knobs.json", () => {
	const hits = [];
	for (const f of all) {
		const s = src(f);
		for (const [re, why] of GONE) { const m = s.match(re); if (m) hits.push(`${f}: ${why} (${m[0]})`); }
	}
	assert.deepEqual(hits, []);
});

// brook 12-06: knobs are nested typed keys read through readConfig().knobs (core/config.ts); every one is read somewhere.
// brook 12-10 (repo split): a plugin's own knob (4u's weekly review) is added by its config part and read by that plugin.
test("each knob is read through readConfig().knobs", () => {
	const reads = { "ui": "knobs.ui", "reload": "knobs.reload.afterDeploy" };
	// brook 2026-12-11: knobs.subagents moved to phi-personal with the subagents plugin (its config part).
	for (const [k, needle] of Object.entries(reads)) assert.ok(all.some(f => !f.startsWith("plugins/core/config") && src(f).includes(needle)), `${k} is read somewhere`);
	assert.ok(!existsSync(root + "plugins/core/knobs.ts"), "no second knob reader");
});
