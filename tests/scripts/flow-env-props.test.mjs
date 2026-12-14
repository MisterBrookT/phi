// @area tools @speed commit
// @passes-on-base property over behaviour already fixed (3b9c7156, 4536b7b3, 7a211e58); it guards the class
// brook 2026-12-09 (refactor phase 4): bug class "the caller's env leaks into a child process": PI_SUBAGENT_* made
// account routing treat each test as the parent's seat (3b9c7156); GIT_* from a commit hook made a temp-repo git call
// write to the real repo (4536b7b3, 7a211e58); NODE_TEST_CONTEXT turned a child into a subtest. Property: for any env,
// the test runner's and the nightly suite's child env drop exactly those and keep everything else.
import assert from "node:assert/strict";
import test from "node:test";
import { check, fc } from "../helpers/props.mjs";
import { childEnv } from "../../scripts/test-run.mjs";
import { suiteEnv } from "../../scripts/ratchet.mjs";

const leaks = k => k === "NODE_TEST_CONTEXT" || k.startsWith("PI_SUBAGENT") || k.startsWith("GIT_");
const key = fc.oneof(fc.constantFrom("NODE_TEST_CONTEXT", "GIT_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE", "PI_SUBAGENT_PARENT", "PI_SUBAGENT_DEPTH", "PATH", "HOME", "PHI_HOME", "GITHUB_TOKEN", "PI_HOME"),
	fc.stringMatching(/^[A-Z][A-Z0-9_]{0,12}$/));
const env = fc.dictionary(key, fc.string({ maxLength: 8 }), { maxKeys: 12 });

const same = (base, out) => {
	for (const [k, v] of Object.entries(base)) {
		if (leaks(k)) assert.equal(k in out, false, `${k} leaked`);
		else assert.equal(out[k], v, `${k} kept`);
	}
};

test("test-run childEnv: no leak, nothing else lost", () => {
	const saved = process.env;
	try {
		check(fc.property(env, e => { process.env = { ...e }; same(e, childEnv()); }));
	} finally { process.env = saved; }
});

// @passes-on-base the property is loosened, not newly asserted; the new rule is in ratchet.test.mjs
// brook 12-11: the suite env also sets PHI_PACKAGES and PHI_HOME (hermetic, tests/scripts/ratchet.test.mjs).
test("nightly suiteEnv: no leak, nothing else lost, coverage dir set", () => {
	check(fc.property(env, e => { const out = suiteEnv(e, "/v8"); const { PHI_PACKAGES, PHI_HOME, ...rest } = e; same(rest, { ...out, PHI_PACKAGES: undefined, PHI_HOME: undefined }); assert.equal(out.NODE_V8_COVERAGE, "/v8"); }));
});
