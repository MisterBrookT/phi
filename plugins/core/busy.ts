// May this session's process end while nobody uses it (session sleep)? A plugin with work only the process knows about says so
// here: `onBusy(pi, "jobs", () => ({ busy: "a job runs", due }))`. Asked over the session's own bus, so a plugin of another package
// needs no import: it answers BUSY_QUERY by putting its answer in the bag under its name. Tests: tests/remote/session/sleep.test.mjs.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { emitBoth, onBoth } from "./both-names.ts";

export const BUSY_QUERY = "phi:busy:query";
/** Each must have answered, or the session stays awake: a package that does not register yet is unknown, not idle. */
export const SOURCES = ["jobs", "subagents", "questions"] as const;
/** `busy`: why it must keep running, in a few words. `due`: when it next has something to do by itself (epoch ms), which wakes it. */
export interface Busy { busy?: string; due?: number }
type Bus = Pick<ExtensionAPI, "events">;

export function onBusy(pi: Bus, name: string, answer: () => Busy): void {
	onBoth(pi.events, BUSY_QUERY, bag => { (bag as Record<string, Busy>)[name] = answer(); });
}
/** Every plugin's answer as one: the first reason, the earliest time. */
export function askBusy(pi: Bus): Busy {
	const bag: Record<string, Busy | undefined> = {};
	try { emitBoth(pi.events, BUSY_QUERY, bag); } catch { return { busy: "a plugin could not say whether it is busy" }; }
	const silent = SOURCES.filter(n => !bag[n]);
	if (silent.length) return { busy: `not known: ${silent.join(", ")}` };
	const all = Object.values(bag), due = all.flatMap(a => a?.due ? [a.due] : []);
	return { busy: all.find(a => a?.busy)?.busy, ...(due.length ? { due: Math.min(...due) } : {}) };
}
