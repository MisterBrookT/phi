// brook 12-27: the inspector's tabs change by one action at a time. A page used to send its whole list back, and a page with an
// old list wiped the Terminal tab. The hub (hub/inspector-routes.ts) applies an action to the saved list. A tab is meant by its name.
// The page and so the relay hold two of these functions: no import from the Mac-only config, not even its InspectorTab.
interface InspectorTab { name: string; icon: string; sections: string[] }

export type InspectorAction =
	/** A new tab at the end. With `section` it holds only that one; when such a tab is there already, nothing changes. */
	| { do: "add"; name: string; icon: string; section?: string }
	| { do: "remove"; tab: string }
	| { do: "rename"; tab: string; name: string }
	/** One place up or down: the tab, or a section inside it. */
	| { do: "move"; tab: string; section?: string; by: -1 | 1 }
	/** Settings' checkbox: a section in or out of a tab. */
	| { do: "section"; tab: string; section: string; on: boolean };

// The two below also run in the page, copied by source: plain JavaScript but for the types, nothing from outside.
/** The tab's id on the page, from its name. Two tabs with one id could not both be shown. */
export function inspectorTabId(name: string) { return String(name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "tab"; }
/** The tab that always stays: Info by name, else (it was renamed) the first with the section `info`. */
export function inspectorInfoTab(tabs: InspectorTab[]) { return tabs.find(t => t.name.trim().toLowerCase() === "info") || tabs.find(t => t.sections.includes("info")); }

const text = (v: unknown, what: string) => { if (typeof v !== "string" || !v.trim()) throw new Error(`${what}: missing`); return v.trim(); };
const swap = <T>(list: T[], at: number, by: number) => {
	const to = at + by;
	if (Math.abs(by) !== 1) throw new Error("by: 1 or -1");
	if (at < 0 || to < 0 || to >= list.length) return list;
	const out = [...list];
	[out[at], out[to]] = [out[to]!, out[at]!];
	return out;
};
function add(tabs: InspectorTab[], a: Extract<InspectorAction, { do: "add" }>): InspectorTab[] {
	const section = a.section === undefined ? undefined : text(a.section, "section"), name = text(a.name, "name");
	if (section && tabs.some(t => t.sections.length === 1 && t.sections[0] === section)) return tabs;
	const taken = new Set(tabs.map(t => inspectorTabId(t.name)));
	let free = name;
	for (let n = 2; taken.has(inspectorTabId(free)); n++) free = `${name} ${n}`;
	return [...tabs, { name: free, icon: text(a.icon, "icon"), sections: section ? [section] : [] }];
}

/** The list after the action; the same list when it changes nothing. Throws what brook should read when it cannot be done. */
export function changeTabs(tabs: InspectorTab[], a: InspectorAction): InspectorTab[] {
	if (a.do === "add") return add(tabs, a);
	const at = tabs.findIndex(t => t.name === a.tab), tab = tabs[at];
	if (a.do === "remove") {
		if (!tab) return tabs; // closed on another device a moment ago
		if (tab === inspectorInfoTab(tabs)) throw new Error("Info stays: it cannot be closed");
		return tabs.filter(t => t !== tab);
	}
	if (!tab) throw new Error("That tab is no longer there");
	const change = (next: Partial<InspectorTab>) => tabs.map(t => t === tab ? { ...t, ...next } : t);
	switch (a.do) {
		case "rename": {
			const name = text(a.name, "name");
			if (name === tab.name) return tabs;
			if (tabs.some(t => t !== tab && inspectorTabId(t.name) === inspectorTabId(name))) throw new Error(`There is already a tab "${name}"`);
			return change({ name });
		}
		case "move": {
			if (a.section === undefined) return swap(tabs, at, a.by);
			const sections = swap(tab.sections, tab.sections.indexOf(a.section), a.by);
			return sections === tab.sections ? tabs : change({ sections });
		}
		case "section": {
			const section = text(a.section, "section"), has = tab.sections.includes(section);
			if (typeof a.on !== "boolean") throw new Error("on: true or false");
			if (has === a.on) return tabs;
			return change({ sections: a.on ? [...tab.sections, section] : tab.sections.filter(k => k !== section) });
		}
		default: throw new Error("do: add, remove, rename, move or section");
	}
}
