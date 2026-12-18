// @area tools @speed pr
// brook 12-18 (otty top 5, item 1): "`phi skill show` stub ... The skill file becomes a few lines that run `phi skill show`,
// and the CLI prints the live instructions generated from the installed commands, so they can't drift. Test: the printed
// text names every installed command."
// Otty's idea (its skill is a stub that runs `otty skill show`): the text comes from what Pi actually loads, never a copy.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../", import.meta.url));

test("`phi skill show` names every slash command the installed Pi loads", () => {
	const d = mkdtempSync(join(tmpdir(), "phi-skill-")), agent = join(d, "agent");
	mkdirSync(agent, { recursive: true });
	// One extra extension, outside phi, so the list can't be a hard-coded copy of phi's own commands.
	writeFileSync(join(d, "extra.ts"), `export default (pi) => pi.registerCommand("zzextra", { description: "an extra command", handler: async () => {} });\n`);
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ packages: [repo], extensions: [join(d, "extra.ts")] }));
	const env = { ...process.env, HOME: d, PI_CODING_AGENT_DIR: agent, PHI_HOME: join(d, "phi"), PHI_REMOTE_PORT: "1" };
	const text = execFileSync(process.execPath, [join(repo, "scripts/phi.mjs"), "skill", "show"], { env, encoding: "utf8", timeout: 60_000 });
	for (const name of ["zzextra", "awake", "cover", "code", "rc", "tool"]) assert.match(text, new RegExp(`/${name}\\b`), name);
	assert.match(text, /an extra command/);
});
