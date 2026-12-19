// @area ui-phone @speed commit
// brook 2026-12-18 (inspector split): "phi's config-defaults.json owns only base parts (Info with base sections only, Board,
// Files); a plugin's defaults add only its own parts (a tab or a section), not a repeat of inspector.tabs."
// brook 12-20 (outputs): Info also lists Outputs, what the session made, last among the base sections.
import test from "node:test";
import assert from "node:assert/strict";

process.env.PHI_PACKAGES = "";
const { configDefaults, addInspectorTabs } = await import("../../plugins/core/config.ts");

test("phi alone: Info (base sections only), Board, Files", () => {
	assert.deepEqual(configDefaults().inspector.tabs.map(t => [t.name, t.sections]), [["Info", ["info", "helpers", "cron", "todo", "outputs"]], ["Board", ["board"]], ["Files", ["files"]]]);
});

test("a plugin adds a section to a tab by name and a new tab at the end; nothing repeats", () => {
	const base = configDefaults().inspector.tabs;
	const out = addInspectorTabs(base, [{ name: "Info", icon: "info", sections: ["foryou", "todo"] }, { name: "Feed", icon: "list", sections: ["feed"] }]);
	assert.deepEqual(out.map(t => [t.name, t.sections]), [["Info", ["info", "helpers", "cron", "todo", "outputs", "foryou"]], ["Board", ["board"]], ["Files", ["files"]], ["Feed", ["feed"]]]);
	assert.deepEqual(base.map(t => t.name), ["Info", "Board", "Files"], "the base list is not changed");
});
