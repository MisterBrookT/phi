// @area tools @speed pr
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; 12-11 a list entry for the new shared session-parent.ts; brook-input.ts listed as shared core; 12-20 agy-idle.ts and 12-27 run-files.ts and 12-24 pi-modules.ts listed as core extensions; the rule is unchanged
// @passes-on-base 2026-12-30: only a list entry for busy.ts; the rule is unchanged
// @passes-on-base 2026-12-30: only a list entry for light-history.ts; the rule is unchanged
// brook 2026-12-01: "replace homegrown dev tooling with mature tools so the repo is mostly its main job" (step 2, dependency-cruiser).
// Rule (brook 11-10, 11-20): a plugin imports only itself and core/ (.dependency-cruiser.cjs, rule plugin-imports-plugin;
// a lazy import() is allowed, the importer still loads alone). Core holds only what 2+ plugins share: a core file that one plugin
// uses lives in that plugin; core files no plugin imports are core's own extensions or registries (CORE_OWN).
// Replaces the regex import scans in tests/core/flow-shared-only.test.mjs and tests/remote/hub/flow-plugins.test.mjs.
// Bug behind it: 9 files with a single user had piled up in core (8cab3f2c); imports between plugins kept them from loading alone (158ec69a); 6 import cycles had grown inside plugins/remote (2026-12-21).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { boundaryCheck, boundaryFindings, cruise } from "../scripts/checks.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const graph = cruise(root);

test("plugins never import another plugin (dependency-cruiser)", () => {
	assert.deepEqual(graph.summary.violations.filter(v => v.rule.name === "plugin-imports-plugin").map(v => `${v.from} -> ${v.to}`), []);
});

// Core's own extensions (package.json "pi.extensions") and the pieces only they use, plus registries tests read across plugins.
const CORE_OWN = new Set([
	"capabilities.ts", "tool.ts", "agy-idle.ts", "pi-modules.ts", // core's own extensions
	"bash-timeout.ts", "tool-overrides.ts", "tool-panel.ts", "tool-panel-view.ts", "tool-settings.ts", // used by them
	// brook 2026-12-10 (repo split): core is the plugin API of installed packages too; these are used by phi-personal's plugins.
	"display-only.ts", "hub-paths.ts", "launch-guard.ts", "launch.ts", "loop-message.ts", "status-once.ts", "usage.ts",
	// brook 2026-12-11 (feature plugins moved to phi-personal): used by remote here and by phi-personal's plugins, so shared.
	// A core file only phi-personal uses lives there (its plugins/shared/).
	"ask-timeout.ts", "hub-plugin.ts", "inject.ts", "live-session.ts", "math-spans.ts", "mermaid.ts", "model-auto.ts", "plan-state.ts",
	"question-events.ts", "session-cache.ts", "single-timer.ts", "strip-line.ts", "turn-resume.ts",
	"session-parent.ts", // brook 12-11: remote's snapshot and phi-personal's state plugin share the parent rule
	"light-history.ts", // a preload Pi starts with (launch.ts names its path): no plugin imports it
	"run-files.ts", // 12-27: the release scripts and remote read the folder of launch-guard.ts with it; the same file is in phi-personal
	"brook-input.ts", // remote emits the phone-composer event; phi-personal's foryou gate listens for it
	"busy.ts", // the names under which phi-personal's jobs, subagents and questions say they are busy (session sleep)
]);

test("every core file is shared by 2+ plugins, or used inside core, or listed as core's own", () => {
	const users = new Map(); // core file -> Set of plugin names ("core" for core files)
	for (const m of graph.modules) for (const d of m.dependencies) {
		const to = d.resolved.match(/^plugins\/core\/([^/]+\.ts)$/)?.[1], from = m.source.split("/")[1];
		if (!to || m.source === d.resolved) continue;
		if (!users.has(to)) users.set(to, new Set());
		users.get(to).add(from);
	}
	const lonely = readdirSync(`${root}plugins/core`).filter(f => f.endsWith(".ts") && !CORE_OWN.has(f)).flatMap(f => {
		const u = users.get(f) ?? new Set(), plugins = [...u].filter(p => p !== "core");
		return u.has("core") || plugins.length >= 2 ? [] : [`${f} (${plugins.join(", ") || "no plugin"})`];
	});
	assert.deepEqual(lonely, [], "move these into the one plugin that uses them");
});

// tools 2026-12-21: the only import rule was plugin-imports-plugin, so nothing inside plugins/remote was checked:
// session/ imported hub/, transports/ imported hub/, and files imported each other in circles. Rule: a folder of
// plugins/remote imports only the folders .dependency-cruiser.cjs allows it (remote-direction), and no files import each
// other in a cycle (no-circular). Today's findings are listed in tests/boundary-baseline.json and that list only shrinks.
test("plugins/remote: no new import against the folder directions and no new cycle; a fixed one leaves the baseline", () => {
	assert.deepEqual(boundaryCheck(root, graph), { added: [], fixed: [] });
});

test("the boundary rules catch a bad import and a cycle (a made-up cruise result)", () => {
	const v = (name, from, to, cycle) => ({ rule: { name }, from, to, ...(cycle ? { cycle: cycle.map(n => ({ name: n })) } : {}) });
	const made = { summary: { violations: [
		v("remote-direction", "plugins/remote/web/a.ts", "plugins/remote/hub/b.ts"),
		v("no-circular", "plugins/remote/hub/y.ts", "plugins/remote/hub/x.ts", ["plugins/remote/hub/x.ts", "plugins/remote/hub/y.ts"]),
		v("no-circular", "plugins/remote/hub/x.ts", "plugins/remote/hub/y.ts", ["plugins/remote/hub/y.ts", "plugins/remote/hub/x.ts"]),
		v("plugin-imports-plugin", "plugins/remote/a.ts", "plugins/other/b.ts"),
	] } };
	assert.deepEqual(boundaryFindings(made, ["remote-direction", "no-circular"]), [
		"no-circular: plugins/remote/hub/x.ts -> plugins/remote/hub/y.ts -> plugins/remote/hub/x.ts", // one cycle, one line, wherever it was entered
		"remote-direction: plugins/remote/web/a.ts -> plugins/remote/hub/b.ts",
	]);
});

test("every folder of plugins/remote has a row in the direction table, so a new folder starts with no imports allowed", () => {
	const config = readFileSync(`${root}.dependency-cruiser.cjs`, "utf8"), table = config.slice(config.indexOf("const REMOTE = {"), config.indexOf("};", config.indexOf("const REMOTE = {")));
	const folders = readdirSync(`${root}plugins/remote`, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
	assert.deepEqual(folders.filter(f => !new RegExp(`\\b${f}: \\[`).test(table)), []);
});
