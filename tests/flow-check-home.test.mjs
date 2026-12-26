// @area tools @speed commit
// @passes-on-base 12-26 home guard: only the setup changed, so that homeRefusal answers and not phiHome's own refusal
// 2026-12-20: "Checks never touch the real home."
// Bug behind it: a scratch desk demoted the live desk.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { sessionParent, agentFields } from "../plugins/core/session-parent.ts";
import { kvSet, kvDel } from "../plugins/core/phidb.ts";

test("a check cannot publish a role or parent or change real kv", t => {
	const home = join(userInfo().homedir, ".phi");
	const old = process.env;
	// Without the test runner's mark: phiHome()'s own refusal (flow-hermetic-home) would answer first.
	process.env = { ...old, NODE_TEST_CONTEXT: "", PHI_CHECK: "1", PHI_HOME: home + "/.", PI_SESSION_ID: "parent" };
	t.after(() => { process.env = old; });
	assert.equal(sessionParent(null, "child"), null);
	assert.deepEqual(agentFields([], { role: "meta" }), {});
	assert.throws(() => kvSet("check", true), /PHI_CHECK=1/);
	assert.throws(() => kvDel("check"), /PHI_CHECK=1/);
	delete process.env.PHI_CHECK;
	assert.deepEqual(agentFields([], { role: "desk" }), {});
	assert.deepEqual(agentFields([{ type: "custom", customType: "phi-agent", data: { role: "desk" } }], {}), { role: "desk" });
});

test("check-home isolates both stores and removes them on exit", () => {
	const out = execFileSync(process.execPath, ["tests/helpers/check-home.mjs", process.execPath, "-e",
		"const e=process.env; console.log(JSON.stringify([e.HOME,e.PHI_HOME,e.PI_CODING_AGENT_DIR,e.PHI_CHECK,e.PIX_HOME ?? null]))"], { env: { ...process.env, PIX_HOME: "/somewhere/.pix" } });
	const [home, phi, agent, check, pix] = JSON.parse(out);
	assert.deepEqual([phi, agent, check], [join(home, ".phi"), join(home, ".pi/agent"), "1"]);
	assert.equal(pix, null, "an inherited PIX_HOME would be the real one");
	assert.equal(existsSync(home), false);
});

function unsafe(source) {
	const code = source.replace(/^\s*(?:\/\/|#).*$/gm, "");
	return /PHI_AGENT["']?\s*[:=](?!=)|\bpi\b[^\n]*--(?:role|agent)\b/.test(code)
		&& !/check-home\.mjs|hermetic\.mjs/.test(code)
		&& !(code.includes("PHI_HOME") && code.includes("PI_CODING_AGENT_DIR") && /mkdtemp|mktemp/.test(code));
}
test("role launches in scripts and tests require a throwaway home", () => {
	assert.ok(unsafe("PHI_AGENT=desk pi"));
	assert.ok(unsafe("pi --role meta"));
	for (const path of globSync("{scripts,tests}/**/*.{mjs,js,ts,sh,py}")) {
		if (path === "tests/remote/mac/remote-mac.test.mjs") continue; // mocked spawn, no process
		assert.ok(!unsafe(readFileSync(path, "utf8")), path);
	}
});
