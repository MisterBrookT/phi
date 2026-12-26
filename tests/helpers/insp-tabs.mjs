// The inspector's tabs as a config file, for a test that needs some to start with. A page changes them by actions only
// (plugins/remote/api/inspector-tabs.ts), so a test writes the file a person would write.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Info with `more` after it; `more` as [name, section] or whole tabs. */
export function setInspTabs(more = [], info = [{ name: "Info", icon: "info", sections: ["info"] }]) {
	const home = process.env.PHI_HOME;
	if (!home) throw new Error("setInspTabs: PHI_HOME is not set (import helpers/hermetic.mjs first)");
	mkdirSync(join(home, "config"), { recursive: true });
	writeFileSync(join(home, "config", "inspector.json"), JSON.stringify({ tabs: [...info, ...more.map(t => Array.isArray(t) ? { name: t[0], icon: t[1], sections: [t[1]] } : t)] }));
}
