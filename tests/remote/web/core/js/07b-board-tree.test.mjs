// @area ui-phone @speed commit
// @passes-on-base brook 12-14 rename orchestrator -> meta: only the role string in the fixture changed; the page shows any role as given
// brook 2026-12-13 (phi-personal docs/agents.md step 6): "The inspector gets a Board tab: the selected group or session as a tree with roles, run states,
// todos, needs-you." Rule: boardTree (core/js/07b-board-tree.ts) puts the selected session's top meta session at the root, its
// sessions under it, each session's runs under the session with the run's agents under the run; needs-you only for this tree;
// no todo count or "now:" line (brook 12-14).
import "../../../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";

test("the Board tab's tree: group root, sessions, runs with their agents, needs-you", async () => {
	const tsrc = (await import("../../../../../plugins/remote/web/core/js/07b-board-tree.ts")).default;
	const t = new Function("esc", `${tsrc}\nreturn { boardTree, boardTreeHtml };`)(s => String(s));
	const board = {
		sessions: [{ id: "orch", name: "tools", role: "meta", busy: true }, { id: "phi", name: "phi", parent: "orch", todo: { done: 1, total: 3, active: "b" }, asks: "merge?" },
			{ id: "w1", name: "worker-1", parent: "phi", kind: "subagent", run: "r1", role: "worker", busy: true }, { id: "lone", name: "lone" }, { id: "o2", name: "life", role: "meta" }],
		groups: [{ id: "orch", members: ["phi"] }, { id: "o2", members: [] }],
		runs: [{ id: "r1", session: "phi", status: "running", label: "build: work 1/3", goal: "g", agents: ["w1"] }],
		needs: [{ session: "phi", text: "merge?" }, { session: "lone", text: "why?" }],
	};
	const shape = n => [n.name, n.role, n.runs.map(r => [r.label, r.agents.map(shape)]), n.kids.map(shape)];
	const tree = t.boardTree(board, "w1");
	assert.deepEqual(tree.roots.map(shape), [["tools", "meta", [], [["phi", "", [["build: work 1/3", [["worker-1", "worker", [], []]]]], []]]]], "the worker sits under its run, not twice");
	assert.deepEqual(tree.needs.map(n => n.text), ["merge?"], "only this group's needs");
	assert.deepEqual(t.boardTree(board, null).roots.map(r => r.name), ["tools", "life"], "no session: every group");
	const html = t.boardTreeHtml(tree);
	for (const s of ["Needs you", "build: work 1/3", "worker", "needs you"]) assert.ok(html.includes(s), s);
	assert.ok(!/todo|now:/.test(html), "no todos on the board, even from an older hub that sends them (brook 12-14)");
	assert.match(t.boardTreeHtml({ roots: [], needs: [] }), /No groups yet/);
});
