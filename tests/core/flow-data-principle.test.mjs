// @area tools @speed commit
// @passes-on-base open source (2026-12-14): Kaji moved to its own repo / synthetic fixture name; the rule is unchanged
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 2026-11-20 (approved, docs/data-model.md top): "Hand-edited -> one config file. Everything code writes -> SQLite db."
// One hand-edited ~/.phi/config.json (knobs, models, accounts list, routing spec, remote). brook 12-06: no account pin; the
// old knobs.json/accounts.json fold is gone (config PR 2: one schema, a one-time scripts/migrate-config.mjs). Code-written
// state in ~/.phi/phi.db kv/log: account usage/health/session records, route printout, mac controls, talk queues, cache
// watch, fast/footer/tools toggles. brook 12-09 (refactor phase 2b): the old-file migration is deleted; old files are ignored.
import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const H = process.env.PHI_HOME = mkdtempSync("/tmp/phi-principle-");
process.env.PI_CODING_AGENT_DIR = mkdtempSync("/tmp/phi-principle-agent-");
const w = (f, v) => { mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v)); };
w(join(H, "config.json"), { knobs: { reload: { afterDeploy: "now" } }, accounts: [{ id: "a", label: "A" }] });

const jiti = createJiti(import.meta.url);
const cfg = await jiti.import("../../plugins/core/config.ts");
const db = await jiti.import("../../plugins/core/phidb.ts");
w(join(H, "accounts-usage.json"), { a: { left: 40, checkedAt: 1 } }); // an old file: never read
db.kvSet("accounts-usage", { a: { left: 41, checkedAt: 1 } });
db.kvSet("accounts-health", { a: { status: 200, reason: "ok", at: 1 } });
db.kvSet("session-accounts", { s1: { active: "a", at: 1 } });


// brook 12-14: Kaji left phi for its own repo (github.com/MisterBrookT/kaji); the privacy cover is the external reader left here.
test("external readers: the privacy cover reads phi.db", () => {
	const cover = readFileSync(new URL("../../plugins/remote/mac/privacy-cover.swift", import.meta.url), "utf8");
	assert.match(cover, /import SQLite3/); assert.doesNotMatch(cover, /mac-controls\.json/);
});

