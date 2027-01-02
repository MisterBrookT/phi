// @area ui-phone @speed commit
// brook 2026-12-18 (inspector split): "phi's config-defaults.json owns only base parts (Info with base sections only, Board,
// Files); a plugin's defaults add only its own parts (a tab or a section), not a repeat of inspector.tabs."
// brook 12-20 (outputs): Info also lists Outputs, what the session made, last among the base sections.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../helpers/temp-dir.mjs";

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

// 2026-01-02: an add-on names its tabs in package.json (`pixInterface.inspectorTabs`), so phi loads no settings code of it.
test("a fresh install shows the tabs an add-on names; one phi cannot use is skipped; its config.ts is never loaded", () => {
	const root = join(tempDir("phi-addon-tabs-"), "addon"); mkdirSync(join(root, "plugins/foryou"), { recursive: true });
	writeFileSync(join(root, "plugins/foryou/config.ts"), 'throw new Error("config.ts was loaded");\n');
	writeFileSync(join(root, "package.json"), JSON.stringify({ name: "theirs", type: "module", pixInterface: { version: 1, inspectorTabs: [{ name: "Info", icon: "info", sections: ["foryou"] }, { name: "Bad", icon: 5, sections: [] }, { name: "Half" }, null, { name: "Feed", icon: "list", sections: ["feed"] }] } }));
	const url = new URL("../../plugins/core/config.ts", import.meta.url).href;
	const out = execFileSync(process.execPath, ["--input-type=module", "-e", `const { configDefaults } = await import(${JSON.stringify(url)}); console.log(JSON.stringify(configDefaults().inspector.tabs.map(t => [t.name, t.sections])))`], { encoding: "utf8", env: { ...process.env, PHI_PACKAGES: root }, stdio: ["ignore", "pipe", "pipe"] });
	assert.deepEqual(JSON.parse(out), [["Info", ["info", "helpers", "cron", "todo", "outputs", "foryou"]], ["Board", ["board"]], ["Files", ["files"]], ["Feed", ["feed"]]]);
});
