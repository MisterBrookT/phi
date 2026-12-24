// @area ui-phone @speed commit
// @passes-on-base brook 12-14 rename orchestrator -> meta: only the role string in the fixture changed; the page shows any role as given
// brook 2026-12-13 (phi-personal docs/agents.md "Two tiers, the board, the sidebar"): "The sidebar is configurable in phi
// (levels, row parts, sort and filter), shared by both pages, one code path; phi's default is today's list."
// Rule: core/js/07-side-model.ts turns items + a config into header and row entries: levels nest headers, `nest` puts a
// session under the one it names as parent (the board's parent wins, brook's drag), collapsed keys hide what is under them,
// parts carry role and run state from the board (no todo part, brook 12-14), sort and filter apply first; a plugin config is
// picked by id or default.
import "../../../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const src = (await import("../../../../../plugins/remote/web/core/js/07-side-model.ts")).default;
const m = new Function("esc", "api", `${src}\nreturn { sideModel, sideConfigAdd, sidePick, set: b => { sideBoard = b; }, sidePartHtml };`)(s => String(s), async () => ({}));
const item = (id, extra = {}) => ({ id, session: { id, parent: extra.parent }, cwd: extra.cwd ?? "/w/phi", ...extra });
const flat = rows => rows.map(r => r.kind === "header" ? `# ${"  ".repeat(r.level)}${r.label}` : `${"  ".repeat(r.depth)}${r.item.id}${r.parts.filter(p => p.text).map(p => ` [${p.text}]`).join("")}`);

test("phi's own configs: flat list (old page), project headers with nested workers (new page)", () => {
	const items = [item("a", { cwd: "/w/phi" }), item("b", { cwd: "/w/hub" }), item("c", { parent: "a" })];
	assert.deepEqual(flat(m.sideModel(items, { levels: [{ key: () => null }], parts: ["name"] })), ["a", "b", "c"], "no headers, no nesting");
	const project = { levels: [{ key: t => t.cwd.split("/").pop() }], nest: true, parts: ["name", "busy"] };
	assert.deepEqual(flat(m.sideModel(items, project)), ["# phi", "a", "  c", "# hub", "b"]);
	assert.deepEqual(flat(m.sideModel(items, project, { collapsed: { "tab:a": true } })), ["# phi", "a", "# hub", "b"], "a collapsed row hides its workers");
	assert.deepEqual(flat(m.sideModel(items, project, { collapsed: { "group:phi": true } })), ["# phi", "# hub", "b"]);
	const rows = m.sideModel(items, project);
	assert.equal(rows[1].children, 1);
	assert.deepEqual(rows[1].parts.map(p => p.k), ["name", "busy"], "page parts pass through for the page to draw");
});

test("a group level from the board, board parents, run state parts (todo is no part), sort and filter", () => {
	const board = {
		sessions: [{ id: "orch", role: "meta", todo: { done: 3, total: 9 } }, { id: "phi", parent: "orch", role: "pi" }, { id: "w1", parent: "phi", kind: "subagent", run: "r1" }, { id: "w2", parent: "phi", kind: "subagent", run: "r0" }, { id: "lone" }],
		runs: [{ id: "r1", session: "phi", status: "running", label: "build: review 2/3" }, { id: "r0", session: "phi", status: "done", label: "build: done" }],
	};
	const items = [item("lone"), item("w2", { parent: "phi" }), item("w1"), item("phi"), item("orch")];
	const cfg = {
		levels: [{ key: (t, x) => { let id = t.session.id; for (let n = 0; x.parentId({ session: { id } }) && n < 9; n++) id = x.parentId({ session: { id } }); return x.board.sessions.some(s => s.parent === id) ? id : null; }, header: (k, list, x) => ({ label: k + " group", parts: [{ k: "n", text: String(list.length) }] }) }],
		nest: true, parts: ["name", "role", "run", "todo"],
		sort: (a, b) => a.id.localeCompare(b.id),
		filter: (t, x) => { const s = x.info(t); return !(s?.kind === "subagent" && !x.board.runs.some(r => r.id === s.run && r.status === "running")); },
	};
	assert.deepEqual(flat(m.sideModel(items, cfg, { board })), ["lone", "# orch group", "orch [meta]", "  phi [build: review 2/3]", "    w1"],
		"the board names w1's parent; the finished w2 is filtered out; role pi is not shown; a todo part draws nothing");
	assert.equal(m.sideModel(items, cfg, { board })[1].parts[0].text, "1", "the header sees its top rows");
});

test("a plugin config is picked by id, else the one marked default, for its pages only", () => {
	assert.equal(m.sidePick("v2", undefined), null, "none registered: the page's own");
	m.sideConfigAdd({ id: "agents", label: "Agents", default: true, pages: ["v2"], levels: [] });
	m.sideConfigAdd({ id: "other", levels: [] });
	assert.equal(m.sidePick("v2", undefined).id, "agents");
	assert.equal(m.sidePick("v1", undefined), null, "not for the old page");
	assert.equal(m.sidePick("v2", "other").id, "other");
	assert.equal(m.sidePick("v2", "phi"), null, "picking phi's own wins over the default");
	assert.equal(m.sidePartHtml({ k: "run", text: "<b>" }), '<span class="part part-run"><b></span>', "the page's esc escapes");
});


// brook 2026-12-14 (screenshot: "ml / ml", "learn / learn", "life / life"): "A meta session is its group, drawn once: the
// group header IS the meta session's row ... its sessions indent under it; a meta with no sessions is one row. Sessions
// with no group go below all groups." Rule: a level with `head: true` draws no header row; the meta session's own row
// leads its group (row.head, row.group), its sessions at depth 1 (their subagents deeper), collapsing it hides them, and
// the rows with no group come after every group.
test("head level: the meta session's row is its group's header, drawn once; no-group rows last", () => {
	const board = { sessions: [{ id: "ml", role: "meta" }, { id: "train", parent: "ml" }, { id: "w", parent: "train" }, { id: "learn", role: "meta" }, { id: "lone" }], groups: [{ id: "ml" }, { id: "learn" }] };
	const items = [item("lone"), item("train"), item("ml"), item("w"), item("learn")];
	const top = (t, x) => { let id = t.session.id; for (let n = 0; x.parentId({ session: { id } }) && n < 9; n++) id = x.parentId({ session: { id } }); return x.board.groups.some(g => g.id === id) ? id : null; };
	const cfg = { levels: [{ key: top, head: true }], nest: true, parts: ["name"] };
	const rows = m.sideModel(items, cfg, { board });
	assert.deepEqual(flat(rows), ["ml", "  train", "    w", "learn", "lone"], "no header rows; ml once; lone after the groups");
	assert.deepEqual(rows.map(r => [r.head ?? false, r.group]), [[true, "ml"], [false, undefined], [false, undefined], [true, "learn"], [false, undefined]]);
	assert.equal(rows[0].children, 1, "ml shows a twisty for its session");
	assert.equal(rows[3].children, 0, "a meta with no sessions is one plain row");
	assert.deepEqual(flat(m.sideModel(items, cfg, { board, collapsed: { "tab:ml": true } })), ["ml", "learn", "lone"], "collapsing ml hides its group");
});

// brook 2026-12-25 (the group view moves from phi-personal into phi). Rule: phi's Groups config is the default only when the
// board has a meta session; a pick still wins. It keeps a running subagent under its session and drops a finished one.
test("Groups: the default with a meta session on the board, phi's own list without one", async () => {
	const groups = (await import("../../../../../plugins/remote/web/core/js/07c-side-groups.ts")).default;
	const g = new Function("esc", "api", `${src}\n${groups}\nreturn { sideModel, sidePick, set: b => { sideBoard = b; } };`)(s => String(s), async () => ({}));
	assert.equal(g.sidePick("v2", undefined), null, "no board yet: the page's own list");
	g.set({ sessions: [{ id: "a", role: "pi" }, { id: "b", parent: "a" }], groups: [{ id: "a" }] });
	assert.equal(g.sidePick("v2", undefined), null, "no meta session: the page's own list");
	assert.equal(g.sidePick("v2", "agents").label, "Groups", "still there to pick");
	const board = { sessions: [{ id: "m", role: "meta" }, { id: "s", parent: "m" }, { id: "w1", parent: "s", kind: "subagent", run: "r1" }, { id: "w0", parent: "s", kind: "subagent", run: "r0" }, { id: "lone" }],
		groups: [{ id: "m" }], runs: [{ id: "r1", session: "s", status: "running", label: "build: review 2/3" }, { id: "r0", session: "s", status: "done", label: "" }] };
	g.set(board);
	for (const page of ["v1", "v2"]) assert.equal(g.sidePick(page, undefined).id, "agents");
	assert.equal(g.sidePick("v2", "phi"), null, "picking phi's own list wins");
	assert.deepEqual(flat(g.sideModel(["lone", "w0", "w1", "s", "m"].map(id => item(id)), g.sidePick("v2", undefined), { board })), ["m", "  s [build: review 2/3]", "    w1", "lone"]);
});
