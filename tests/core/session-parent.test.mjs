// @area background/subagents @speed commit
// brook 2026-12-11 (plan): "worker sessions nest under the session that started them in the new page's sidebar."
// Rule: a session's parent is the helper run folder it sits in, else PI_SESSION_ID inherited from the bash tool of the
// session that started it; its own id is never its parent.
import assert from "node:assert/strict";
import test from "node:test";
import { helperRun, sessionParent } from "../../plugins/core/session-parent.ts";

const helperFile = "/s/--w--/2026-12-06T12-33-57-575Z_01a24b58-c146/be685260-8250-439d-8a8f-03fd5366ea55/run-2/session.jsonl";

test("a helper's session file names its parent and run", () => {
	assert.deepEqual(helperRun(helperFile), { parent: "01a24b58-c146", run: "be685260-8250-439d-8a8f-03fd5366ea55", child: 2 });
	assert.equal(helperRun("/s/--w--/2026-12-06T12-33-57-575Z_abc.jsonl"), null);
});

test("the helper path wins over the inherited env", () => {
	assert.equal(sessionParent(helperFile, "me", { PI_SESSION_ID: "other" }), "01a24b58-c146");
});

test("a bash-started worker takes PI_SESSION_ID as its parent", () => {
	assert.equal(sessionParent("/s/--w--/x_me.jsonl", "me", { PI_SESSION_ID: "lead" }), "lead");
	assert.equal(sessionParent(undefined, "me", {}), null);
});

test("its own id is no parent", () => {
	assert.equal(sessionParent("/s/--w--/x_me.jsonl", "me", { PI_SESSION_ID: "me" }), null);
});
