// @area tools @speed pr
// tools 2026-12-24 (nightly-1224): Pi start took 15-58 s for ~3 s of CPU on a Mac short of memory. Plugin parts (host.ts,
// loaded with require) and pi-subagents are native modules, so their imports of Pi's packages read ~1,700 files from disk
// although Pi's bundle holds the same packages in memory; two upgrade checks timed out on it and blocked a release.
// Rule: a native module inside Pi gets Pi's own copy of its packages, and reads none of their files.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "../..");
const read = f => JSON.parse(readFileSync(f, "utf8"));

test("a native module in Pi shares Pi's packages and reads none of their files", { timeout: 90_000 }, t => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "phi-pi-modules-")));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const names = ["@earendil-works/pi-coding-agent", "@earendil-works/pi-agent-core", "@earendil-works/pi-tui", "@earendil-works/pi-ai", "typebox", "typebox/compile", "typebox/value"];
	const body = names.map((n, i) => `import * as m${i} from ${JSON.stringify(n)};`).join("\n");
	const all = `[${names.map((_, i) => `m${i}`).join(", ")}]`;
	// The native file sits in the repo's tree on a base run too, so its bare imports resolve either way.
	const part = join(root, "node_modules", `.phi-pi-modules-${process.pid}.mjs`);
	writeFileSync(part, `${body}\nexport const mods = ${all};\n`);
	t.after(() => rmSync(part, { force: true }));
	const ext = join(dir, "ext.ts"), out = join(dir, "out.json"), loaded = join(dir, "loaded.json"), agent = join(dir, "agent");
	writeFileSync(ext, `${body}
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
export default () => {
	const { mods } = createRequire(import.meta.url)(${JSON.stringify(part)}), mine: any[] = ${all};
	// Same value for every export the native module sees, and none missing.
	writeFileSync(${JSON.stringify(out)}, JSON.stringify(mine.map((m, i) => Object.keys(m).filter(k => k !== "default" && m[k] !== mods[i][k]))));
};
`);
	const probe = join(dir, "probe.cjs");
	writeFileSync(probe, `const seen = []; require("node:module").registerHooks({ load(u, c, next) { seen.push(u); return next(u, c); } });
process.on("exit", () => require("node:fs").writeFileSync(${JSON.stringify(loaded)}, JSON.stringify(seen)));`);
	mkdirSync(agent);
	const pkg = join(root, "node_modules/@earendil-works/pi-coding-agent");
	execFileSync(process.execPath, ["--require", probe, join(pkg, read(join(pkg, "package.json")).bin.pi), "--no-extensions", "-e", join(root, read(join(root, "package.json")).pi.extensions[0]), "-e", ext, "--list-models", "none"],
		{ cwd: dir, stdio: "ignore", timeout: 80_000, env: { ...process.env, HOME: dir, PI_CODING_AGENT_DIR: agent, PI_OFFLINE: "1" } });
	const files = read(loaded).filter(u => /\/node_modules\/(typebox|@earendil-works\/pi-(ai|tui|agent-core))\//.test(u));
	assert.deepEqual(files.slice(0, 5), [], `${files.length} files of Pi's packages read from disk`);
	assert.deepEqual(read(out), names.map(() => []), "every export is Pi's own");
});
