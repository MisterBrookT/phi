// One live line per session (brook 11-09: "sidebar cannot show they are working"): the spinner row and every session
// list row (hub /api/sessions, iPad, iPhone, desktop page) show this same text. Plain JS inside the bodies: the phone
// page embeds these functions' source, so the hub and the page run the very same code.
export interface LiveSession {
	busy?: boolean; question?: unknown; peerWait?: string;
	/** Running background jobs (core/background-state.ts): working for Otty and the session list, no spinner-row text. */
	jobs?: number;
	screen?: { kind: string; status?: { text: string; kind: string }; subagents?: { running?: boolean }[] }[];
	footer?: { status?: string };
	subagents?: { running?: boolean }[];
}

/** The wait the spinner row carries: the screen model's wait row only (brook 11-10, core step 4e: one source; no
 * footer.status or peerWait fallback, every sender ships `screen`). */
function liveWait(s: LiveSession | undefined): string {
	const screen = s && Array.isArray(s.screen) ? s.screen : [];
	const st = screen.find(r => r.kind === "status")?.status;
	return st && st.kind === "wait" ? st.text : "";
}

/** The spinner's text: Pi's own working text only (brook 12-03: "the working spinner keeps Pi's original style").
 * "Thinking..." while a turn runs, nothing idle or while asking. Waits, helpers and the next check ride the strip. */
export function liveLine(s: LiveSession | undefined): string {
	return s && !s.question && s.busy ? "Thinking..." : "";
}

/** What a session is doing, for the session lists and Otty's program status (not the spinner): the wait first, then
 * "Thinking..." while a turn runs, then "N workers running"; idle shows nothing; none while asking. */
export function liveActivity(s: LiveSession | undefined): string {
	if (!s || s.question) return "";
	const wait = liveWait(s);
	if (wait) return wait;
	if (s.busy) return "Thinking...";
	const screen = Array.isArray(s.screen) ? s.screen : [];
	const n = (screen.find(r => r.kind === "subagents")?.subagents || []).filter(r => r.running !== false).length;
	return n > 0 ? n + (n > 1 ? " workers running" : " worker running") : "";
}

/** What the phone must never be behind on (brook 11-14 "the filter in iPhone or iPad is not consistent with what is
 * shown in Mac"): the live line plus every screen row and the footer, the very parts the Mac draws. A change in any
 * of them pushes at once. */
export function screenKey(s: LiveSession | undefined): string {
	return liveActivity(s) + "\n" + JSON.stringify([s?.screen ?? null, s?.footer ?? null]);
}
