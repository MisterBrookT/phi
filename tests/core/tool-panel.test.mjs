// @area tools @speed commit
// @passes-on-base 2026-01-02 the test sets the add-on's switch itself, as phi no longer has a function for it
// @passes-on-base 2027-01-02 taken over from phi's add-on, which tested phi's own code; the code did not change
import assert from "node:assert/strict";
import test from "node:test";
import {
	buildPanel,
	CAPABILITIES,
	capabilityTargets,
	capabilityById,
	formatTokens,
	panelSummary,
	panelGroup,
} from "../../plugins/core/tool-panel.ts";

const tool = (name, description = "d") => ({
	name,
	description,
	parameters: { type: "object" },
	sourceInfo: { source: "builtin", path: `<builtin:${name}>` },
});

const ALL = [
	"read", "bash", "todo",
	"web_search", "fetch_content",
	"subagent", "subagent_supervisor",
	"computer", "act_ui", "observe_ui", "launch_browser",
	"mcp__excalidraw",
].map((name) => tool(name));

test("basic tools are listed individually", () => {
	const model = buildPanel(ALL, ["read", "bash", "todo"]);
	const names = model.rows.filter((row) => row.kind === "tool").map((row) => row.name);
	assert.deepEqual(names.sort(), ["bash", "read", "todo"]);
});

test("the capabilities are single rows, labelled as the user named them", () => {
	const model = buildPanel(ALL, []);
	const labels = model.rows.filter((row) => row.kind === "capability").map((row) => row.label);
	assert.deepEqual(labels, ["Subagent", "Computer", "MCP", "Web", "Fast"]);
});

// brook 11-10: /fast became a /tool row. Fast mode owns no tools, so its row always shows, on or off from the setting.
test("the Fast row owns no tools and shows the fast-mode setting", async () => {
	const setFastModeEnabled = on => { globalThis[Symbol.for("@brooktang/pi-x/fast-mode")] = on; }; // the add-on's switch
	const fast = () => buildPanel([], []).rows.find((row) => row.id === "fast");
	setFastModeEnabled(true);
	assert.deepEqual([fast().on, fast().toolCount], [true, 0]);
	setFastModeEnabled(false);
	assert.equal(fast().on, false);
});

test("rows use fixed functional groups and alphabetical names, not schema cost", () => {
	const tools = ["write", "read", "bash", "todo", "job", "check", "session", "question", "lsp_fix", "lsp_diagnostics", "web_search", "subagent", "custom_z", "custom_a"].map(name => tool(name));
	const model = buildPanel(tools, []);
	assert.deepEqual(model.rows.map(row => row.id), ["bash", "read", "write", "check", "job", "question", "session", "subagent", "todo", "lsp_diagnostics", "lsp_fix", "web", "fast", "custom_a", "custom_z"]);
	assert.deepEqual([...new Set(model.rows.map(panelGroup))], ["Core tools", "Workflow", "Code checks", "Capabilities", "Other"]);
	const changedCosts = tools.toReversed().map((entry, i) => ({ ...entry, description: "x".repeat(i * 1000) }));
	assert.deepEqual(buildPanel(changedCosts, ["read"]).rows.map(row => row.id), model.rows.map(row => row.id));
});

test("the delegation capability is called Subagent, not Delegation", () => {
	const subagent = CAPABILITIES.find((capability) => capability.id === "subagent");
	assert.equal(subagent.label, "Subagent");
	assert.deepEqual(subagent.primary, ["subagent"]);
	assert.deepEqual(subagent.secondary, ["subagent_supervisor"]);
	assert.ok(!CAPABILITIES.some((capability) => /delegation/i.test(capability.label)));
});

test("no tool appears both individually and inside a capability", () => {
	const model = buildPanel(ALL, []);
	const individual = new Set(model.rows.filter((row) => row.kind === "tool").map((row) => row.name));
	for (const row of model.rows) {
		if (row.kind !== "capability") continue;
		for (const owned of row.tools) {
			assert.ok(!individual.has(owned.name), `${owned.name} is listed twice`);
		}
	}
});

test("MCP server tools fold into the MCP capability rather than the basic list", () => {
	const model = buildPanel(ALL, ["mcp__excalidraw"]);
	const individual = model.rows.filter((row) => row.kind === "tool").map((row) => row.name);
	assert.ok(!individual.includes("mcp__excalidraw"));
	const mcp = model.rows.find((row) => row.id === "mcp");
	assert.ok(mcp.tools.some((entry) => entry.name === "mcp__excalidraw"));
});

test("turning Computer on enables only the wrapper, not the backend primitives", () => {
	// Enabling the capability must cost one schema, not twelve; the wrapper
	// calls the primitives itself.
	const computer = capabilityById("computer");
	const targets = capabilityTargets(computer, true, ALL.map((entry) => entry.name));
	assert.deepEqual(targets, ["computer"]);
});

test("turning Computer off clears the primitives too, leaving no schema behind", () => {
	const computer = capabilityById("computer");
	const targets = capabilityTargets(computer, false, ALL.map((entry) => entry.name));
	assert.ok(targets.includes("computer"));
	for (const name of ["act_ui", "observe_ui", "launch_browser"]) {
		assert.ok(targets.includes(name), `${name} should be turned off with the capability`);
	}
});

test("turning MCP off also clears the per-server tools it cannot name in advance", () => {
	const mcp = capabilityById("mcp");
	const targets = capabilityTargets(mcp, false, ALL.map((entry) => entry.name));
	assert.ok(targets.includes("mcp__excalidraw"));
});

test("a capability reads as on when its primary tools are active", () => {
	const on = buildPanel(ALL, ["computer"]).rows.find((row) => row.id === "computer");
	assert.equal(on.on, true);
	assert.equal(on.activeCount, 1);
	assert.equal(on.toolCount, 4, "the advanced view still holds every tool it owns");

	const off = buildPanel(ALL, []).rows.find((row) => row.id === "computer");
	assert.equal(off.on, false);
});

test("a capability whose package is absent is not shown", () => {
	const model = buildPanel([tool("read"), tool("bash")], ["read"]);
	assert.deepEqual(model.rows.map((row) => row.id), ["bash", "read", "fast"], "only the tool-less Fast row remains");
});

test("Computer and Fast default off; MCP follows Pi's exposure; Web and Subagent default on", () => {
	const defaults = Object.fromEntries(CAPABILITIES.map((c) => [c.id, c.defaultOn]));
	assert.deepEqual(defaults, { web: true, subagent: true, computer: false, mcp: true, fast: false });
});

test("token figures are labelled as estimates, not measurements", () => {
	assert.equal(formatTokens(1234), "~1,234 est. tokens");
	assert.match(panelSummary(buildPanel(ALL, ["read"])), /estimated/);
});

// brook 11-10: the summary names the calls a script has today (look, act), not the old ones (roots, observe).
test("the Computer row's summary names look and act", () => {
	const { summary } = CAPABILITIES.find(c => c.id === "computer");
	assert.match(summary, /look/); assert.match(summary, /act/); assert.doesNotMatch(summary, /roots|observe/);
});
