// @area tools @speed pr
// @passes-on-base a list entry for a new core extension (agy-idle.ts); the rule is unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; 12-11 a list entry for the new shared session-parent.ts; brook-input.ts listed as shared core; the rule is unchanged
// brook 2026-12-01: "replace homegrown dev tooling with mature tools so the repo is mostly its main job" (step 2, dependency-cruiser).
// Rule (brook 11-10, 11-20): a plugin imports only itself and core/ (.dependency-cruiser.cjs, rule plugin-imports-plugin;
// a lazy import() is allowed, the importer still loads alone). Core holds only what 2+ plugins share: a core file that one plugin
// uses lives in that plugin; core files no plugin imports are core's own extensions or registries (CORE_OWN).
// Replaces the regex import scans in tests/core/flow-shared-only.test.mjs and tests/remote/hub/flow-plugins.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const cruise = () => {
	const r = spawnSync(process.execPath, ["node_modules/dependency-cruiser/bin/dependency-cruiser.mjs", "plugins", "--config", ".dependency-cruiser.cjs", "--output-type", "json"], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 });
	assert.ok(r.stdout.trim().startsWith("{"), r.stderr);
	return JSON.parse(r.stdout);
};
const graph = cruise();

test("plugins never import another plugin (dependency-cruiser)", () => {
	assert.deepEqual(graph.summary.violations.filter(v => v.rule.name === "plugin-imports-plugin").map(v => `${v.from} -> ${v.to}`), []);
});

// Core's own extensions (package.json "pi.extensions") and the pieces only they use, plus registries tests read across plugins.
const CORE_OWN = new Set([
	"capabilities.ts", "tool.ts", "agy-idle.ts", // core's own extensions
	"bash-timeout.ts", "tool-overrides.ts", "tool-panel.ts", "tool-panel-view.ts", "tool-settings.ts", // used by them
	// brook 2026-12-10 (repo split): core is the plugin API of installed packages too; these are used by phi-personal's plugins.
	"display-only.ts", "hub-paths.ts", "launch-guard.ts", "launch.ts", "loop-message.ts", "status-once.ts", "usage.ts",
	// brook 2026-12-11 (feature plugins moved to phi-personal): used by remote here and by phi-personal's plugins, so shared.
	// A core file only phi-personal uses lives there (its plugins/shared/).
	"ask-timeout.ts", "hub-plugin.ts", "inject.ts", "live-session.ts", "math-spans.ts", "mermaid.ts", "model-auto.ts", "plan-state.ts",
	"question-events.ts", "session-cache.ts", "single-timer.ts", "strip-line.ts", "turn-resume.ts",
	"session-parent.ts", // brook 12-11: remote's snapshot and phi-personal's state plugin share the parent rule
	"brook-input.ts", // remote emits the phone-composer event; phi-personal's foryou gate listens for it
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