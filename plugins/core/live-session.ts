// One live state per session (brook 11-09: "can we solve this inconsistency?"). The Otty sidebar (OSC 7501,
// terminal-support/program-status.ts) and the hub's /api/sessions `live` (what remote/index.ts publishes) both build the
// LiveSession here from the same inputs, so liveLine (core/live-line.ts) sees identical data on every surface.
import type { LiveSession } from "./live-line.ts";
import { phoneFooter, screenState, withWorking, workingPart, type ScreenRow } from "./screen-state.ts";

type FooterStatus = ReturnType<typeof phoneFooter>;
import { backgroundState } from "./background-state.ts";
import { currentSubagentRows, type SubagentRow } from "./subagent-line.ts";

export interface LiveInputs<Q> { busy: boolean; jobs?: number; question?: Q; screen: ScreenRow[]; footer: FooterStatus; subagents: SubagentRow[] }

/** The fields liveLine reads, from one set of inputs (pure, so tests feed it any state). The screen gains the working
 * row (screen-state.ts workingPart), so every screen draws the Working/Thinking line from this very session. */
export function liveSession<Q>(i: LiveInputs<Q>): LiveSession & { busy: boolean; question?: Q; screen: ScreenRow[]; footer: FooterStatus; subagents: SubagentRow[] } {
	const base = { busy: !!i.busy, ...(i.jobs ? { jobs: i.jobs } : {}), ...(i.question ? { question: i.question } : {}), screen: i.screen.filter(r => r.kind !== "working"), footer: i.footer, subagents: i.subagents };
	return { ...base, screen: withWorking(base.screen, workingPart(base)) as ScreenRow[] };
}

/** This process's live inputs right now, all read from the one store (core/screen-state.ts). */
// `tools`: the active tool names, read-only, so `npm run doctor` can name a session started before an upgrade (brook 11-10).
export function currentLiveSession<Q>(pi: { events: { emit(name: string, data: unknown): void }; getActiveTools?: () => string[] }, busy: boolean, question?: Q) {
	let tools: string[] | undefined;
	try { tools = pi.getActiveTools?.(); } catch {}
	return { ...liveSession({ busy, jobs: backgroundState(pi).running, question, screen: screenState(), footer: phoneFooter(), subagents: currentSubagentRows() }), ...(Array.isArray(tools) ? { tools } : {}) };
}
