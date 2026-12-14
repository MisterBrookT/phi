import { truncateToWidth } from "@earendil-works/pi-tui";
/**
 * brook 11-14 (AI-slop rescan): every row Phi draws reads like native Pi. No "·" separators (two spaces instead), and
 * every collapsed thing says what Pi says: "... (N more lines, ctrl+o to expand)" / "... (N earlier lines, ...)",
 * never "click to expand", "x to expand" or "N rows hidden". Upstream rows Phi renders (pi-subagents results,
 * messages, widgets, the open subagent view) go through nativeLine too. ANSI styling is kept.
 */
const A = "(?:\\x1b\\[[0-9;]*m)*";
const DOT = new RegExp(`\\s*${A}\\s*[\u00b7\u2022]\\s*${A}\\s*`, "g");
export function nativeLine(line: string): string {
	// brook 11-17 ("press the expand key? no dude ... ctrl+o to expand, same with pi official"): upstream's
	// "Press <key> for full output / live detail" hint and its "[fresh]"/"[fork]" chip become Pi's wording.
	line = line.replace(new RegExp(`Press ${A}(?:the expand key|[^\\s\x1b]+)${A} for (?:full output|live detail)[^\x1b]*`, "g"), "(ctrl+o to expand)")
		.replace(new RegExp(`^(\\s*${A})\\[(?:fresh|fork|mixed)\\]${A} `), "$1");
	if (!/[\u00b7\u2022…]|to (expand|collapse)|(rows|lines) hidden/.test(line)) return line;
	let out = line
		// "… N rows hidden" / "… N lines hidden" / "… N earlier lines" -> Pi's "... (N more lines" (closed below)
		.replace(/(?:…|\.\.\.)\s*(\d+) (rows|lines|live-detail lines) hidden\b/g, (_m, n, w) => `\u0000${n} more ${w === "rows" ? "rows" : "lines"}`)
		.replace(/(?:…|\.\.\.)\s*(\d+) (earlier|more) (lines|rows)\b/g, "\u0000$1 $2 $3")
		// any expand hint, in any wording or key -> ", ctrl+o to expand" after a count, else " (ctrl+o to expand)"
		.replace(new RegExp(`\\s*${A}(?:[\u00b7\u2022,]\\s*)?${A}\\(?${A}(?:click|x|tap|enter|ctrl\\+o|Ctrl\\+O)${A} to (expand|collapse)${A}\\)?`, "g"), (_m, w) => `\u0001${w}`)
		.replace(DOT, m => (m.includes("\x1b") ? m.replace(/[\u00b7\u2022]/, "").replace(/\s+/g, " ").replace(/^ ?/, "  ").replace(/ ?$/, "") : "  "));
	out = out.replace(/\u0000([^\u0001]*?)(?:,\s*)?(\u0001(expand|collapse))?(?=$|\s*\x1b|\s*\))/g, (_m, body, _h, w) => `... (${body.trim()}${w ? `, ctrl+o to ${w}` : ""})`);
	out = out.replace(/\u0000/g, "... (").replace(/\u0001(expand|collapse)/g, " (ctrl+o to $1)");
	return out.replace(/\)\)+/g, ")");
}
const NATIVE = new WeakSet<object>();
/** A rendered component whose lines go through nativeLine. */
export function nativeComponent<T>(c: T): T {
	if (!c || typeof c !== "object" || typeof (c as any).render !== "function" || NATIVE.has(c as object)) return c;
	// A Proxy, so the component keeps its class and state; render goes through nativeLine once.
	const p = new Proxy(c as object, { get(t, k, r) {
		if (k !== "render") { const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; }
		return (w: number) => ((t as any).render(w) as string[]).map(l => { const n = nativeLine(l); return n === l ? l : truncateToWidth(n, w); });
	} });
	NATIVE.add(p); NATIVE.add(c as object);
	return p as T;
}
