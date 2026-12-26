// @area tools @speed commit
// @passes-on-base the base check preloads this checkout's tests/helpers/hermetic.mjs (test-run.mjs HERMETIC), the code under test; red on 10569d5 with its own preload
// brook 2026-12-16: "point HOME, Pi's agent dir and PHI_HOME at ONE fresh temp dir per test process" (testing.md rule 2).
// Rule: under the test preload, os.homedir(), ~/.pi/agent (Pi's getAgentDir) and ~/.phi (phiHome) all sit in one fresh
// temp dir, never the user's real home. A file that must see the real paths tags its header with the real-paths tag (no preload).
import test from "node:test";
import assert from "node:assert/strict";
import { homedir, tmpdir, userInfo } from "node:os";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { phiHome } from "../../plugins/core/phi-home.ts";

const real = p => realpathSync(p);

test("HOME, the Pi agent dir and the phi home are one temp dir", () => {
	const home = homedir();
	assert.ok(real(home).startsWith(real(tmpdir())), `HOME ${home} is not under ${tmpdir()}`);
	assert.notEqual(home, userInfo().homedir);
	assert.equal(process.env.PI_CODING_AGENT_DIR, join(home, ".pi/agent"));
	assert.equal(phiHome(), join(home, ".phi"));
});

// brook 2026-12-18 (nightly 12-17 triage: 47.5k phi-test-home-* dirs piled up in TMPDIR): the preload removes the temp home
// it made when the test process exits, so no run leaves one behind.
test("the temp home the preload made is gone after the process exits", async () => {
	const { spawnSync } = await import("node:child_process");
	const { existsSync, mkdtempSync, rmSync } = await import("node:fs");
	const tmp = mkdtempSync(join(tmpdir(), "herm-exit-"));
	try {
		const env = { ...process.env, HOME: userInfo().homedir, TMPDIR: tmp };
		delete env.PI_CODING_AGENT_DIR; delete env.PHI_HOME; delete env.NODE_TEST_CONTEXT;
		const helper = join(import.meta.dirname, "../helpers/hermetic.mjs");
		const r = spawnSync(process.execPath, ["--import", helper, "-e", "require('fs').writeFileSync(process.env.HOME + '/x', 'y'); console.log(process.env.HOME)"], { env, encoding: "utf8" });
		const home = r.stdout.trim();
		assert.equal(r.status, 0, r.stderr);
		assert.match(home, /\/t-\w{6}\/h$/);
		assert.equal(existsSync(home), false, `${home} left behind`);
	} finally { rmSync(tmp, { recursive: true, force: true }); }
});

// tools 2026-12-24: tests left thousands of folders in the Mac's temp folder. Rule: a test process and its children get one
// temp folder of their own, gone at exit; jiti's compile cache stays the shared one and is never removed with it; the
// folder's name is short, because a unix socket path on macOS has at most 103 characters.
test("everything a test process puts in the temp folder is gone after it exits; the shared jiti cache stays", async () => {
	const { spawnSync } = await import("node:child_process");
	const { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = await import("node:fs");
	const tmp = mkdtempSync(join(tmpdir(), "herm-tmp-"));
	try {
		mkdirSync(join(tmp, "jiti")); writeFileSync(join(tmp, "jiti/kept"), "1");
		const env = { ...process.env, HOME: userInfo().homedir, TMPDIR: tmp };
		delete env.PI_CODING_AGENT_DIR; delete env.PHI_HOME; delete env.NODE_TEST_CONTEXT;
		const helper = join(import.meta.dirname, "../helpers/hermetic.mjs");
		const leave = "const fs = require('fs'), os = require('os'), p = require('path'); fs.writeFileSync(fs.mkdtempSync(p.join(os.tmpdir(), 'left-')) + '/x', 'y');";
		const script = `${leave} fs.writeFileSync(p.join(os.tmpdir(), 'jiti/new'), '2'); require('child_process').execFileSync(process.execPath, ['--import', ${JSON.stringify(helper)}, '-e', ${JSON.stringify(leave)}]); console.log(os.tmpdir()); process.exitCode = 3;`;
		const r = spawnSync(process.execPath, ["--import", helper, "-e", script], { env, encoding: "utf8" });
		assert.equal(r.status, 3, r.stderr);
		assert.deepEqual(readdirSync(tmp), ["jiti"]);
		assert.equal(readFileSync(join(tmp, "jiti/kept"), "utf8") + readFileSync(join(tmp, "jiti/new"), "utf8"), "12");
		assert.ok(r.stdout.trim().length - tmp.length <= 9, r.stdout);
	} finally { rmSync(tmp, { recursive: true, force: true }); }
});
// tools 2026-12-26: a test set PHI_HOME back to an unset value, which stores the text "undefined"; its log went into the repo.
test("PHI_HOME unset or empty means ~/.phi; a relative one, such as the text \"undefined\", is refused", () => {
	for (const env of [{}, { PHI_HOME: "" }]) assert.equal(phiHome(env), join(homedir(), ".phi"));
	assert.equal(phiHome({ PHI_HOME: "/x/phi" }), "/x/phi");
	for (const PHI_HOME of ["undefined", "phi", "./phi"]) assert.throws(() => phiHome({ PHI_HOME }), /absolute path/);
});

// phi 2026-12-26: plain `node --test` on a file that does not import the preload used the real ~/.phi, and its test hub started
// a terminal host on the live socket. Rule: such a test gets an error that names the right command; a normal process does not.
test("a test process without the preload may not use the real ~/.phi", async () => {
	const { spawnSync } = await import("node:child_process");
	const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
	const dir = mkdtempSync(join(tmpdir(), "herm-plain-")), src = new URL("../../plugins/core/phi-home.ts", import.meta.url).href;
	try {
		const file = join(dir, "plain.test.mjs"), code = `import { phiHome } from ${JSON.stringify(src)}; console.log("home=" + phiHome());`;
		writeFileSync(file, `import test from "node:test"; test("x", async () => { ${code.replace(/^import \{ phiHome \} from (.*?);/, "const { phiHome } = await import($1);")} });`);
		const env = { ...process.env, HOME: userInfo().homedir }; for (const k of ["PHI_HOME", "NODE_TEST_CONTEXT", "NODE_OPTIONS"]) delete env[k];
		const plain = spawnSync(process.execPath, ["--test", file], { env, encoding: "utf8" });
		assert.equal(plain.status, 1); assert.match(plain.stdout, /may not use the real ~\/\.phi: run it with node --import/);
		const loaded = spawnSync(process.execPath, ["--import", join(import.meta.dirname, "../helpers/hermetic.mjs"), "--test", file], { env, encoding: "utf8" });
		assert.equal(loaded.status, 0, loaded.stdout);
		const normal = spawnSync(process.execPath, ["--input-type=module", "-e", code], { env, encoding: "utf8" });
		assert.equal(normal.stdout.trim(), `home=${join(userInfo().homedir, ".phi")}`, normal.stderr);
	} finally { rmSync(dir, { recursive: true, force: true }); }
});
